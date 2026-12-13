import { Grid } from "@/types/grid";
import { Panel, CopyPanel } from "@/types/panel";
import { PanelPlacement, PhasedSolution, PhaseGrids } from "@/types/panel-placement";
import { Result } from "@/types/path";
import { evaluateAllPaths } from "./pathfinding/wolf-evaluation";
import { placePanels, canPlaceSinglePanel } from "./panels";
import { SwapOperation } from "./grid-utils";
import {
  applySwapPanel,
  canSelectFirstSwapTarget,
  canSelectSecondSwapTarget,
} from "./swap-panel-operations";
import { createCombinedNextGrid } from "./wolf-movement";
import { PanelInventory } from "@/types/panel-inventory";
import {
  collectPlacedFlagInInventory,
  createPanelInventory,
  placePanelInInventory,
  resetPanelInventory,
} from "./panel-inventory";
import {
  collectDistinctPlacements,
  createPlacementCollector,
  PlacementState,
} from "./placement-collector";

/**
 * 解探索の方針
 *
 * 1. 盤面のつながりを調べる（同じ状態は1回だけ探索する）
 * 2. つながりをたどって、クリアまでの手順をすべて組み立てる
 *
 * 同じ状態に別の手順で着いた場合も、つながりとして残すので別解は消えない。
 * 省くのは次の3つだけ。
 * - 置く順番・入れ替えの選ぶ順番・同形パネルの違いだけの、同じ手
 * - 別の解に余計なパネルを足しただけの手
 * - 休憩で以前と同じ状態に戻るループ
 */

/** 組み立てる解の上限（これを超えたら isTruncated を立てる） */
const MAX_SOLUTIONS = 1000;
/** 手順の組み立てで調べる回数の上限 */
const MAX_ROUTE_STEPS = 200_000;

/** パラメータ */
export interface ExploreParams {
  initialGrid: Grid;
  panels: Panel[];
  findAll: boolean; // false: 最初の解のみ返す
}

export interface ExploreResult {
  solutions: PhasedSolution[];
  isTruncated: boolean; // 上限で打ち切り、出していない解がある可能性がある
}

/** 再生1回分の手（パネル配置と、旗・スイッチ到達後に自動で続くフェーズ） */
interface PlayOption {
  placements: PanelPlacement[];
  phaseGrids: PhaseGrids[];
}

/** フェーズ開始時の状態と、そこからの再生結果 */
interface PhaseNode {
  grid: Grid;
  panelInventory: PanelInventory;
  phaseHistory: Grid[];
  clearOptions: PlayOption[];
  restOptions: Map<string, PlayOption[]>; // 休憩後の状態キー → そこへ着く手
}

/** 再生結果 */
type PlayOutcome =
  | { type: 'clear'; followingGrids: Grid[] }
  | { type: 'rest'; followingGrids: Grid[]; nextGrid: Grid; flagCount: number }
  | { type: 'none' };

/** 解探索（フェーズ数の少ない順、同じならパネル数の少ない順） */
export const exploreSolutions = (opts: ExploreParams): PhasedSolution[] => {
  const { solutions } = exploreSolutionsWithStatus(opts);
  return opts.findAll ? solutions : solutions.slice(0, 1);
};

/** 解探索（打ち切りの有無つき） */
export const exploreSolutionsWithStatus = (
  { initialGrid, panels }: Omit<ExploreParams, 'findAll'>,
): ExploreResult => {
  const { nodes, startKey, isTruncated: isGraphTruncated } = buildPhaseGraph(initialGrid, panels);
  const { solutions, isTruncated: isRouteTruncated } = buildSolutions(nodes, startKey);

  const countPanels = (solution: PhasedSolution) =>
    solution.phases.reduce((total, placements) => total + placements.length, 0);
  solutions.sort(
    (a, b) => a.phases.length - b.phases.length || countPanels(a) - countPanels(b),
  );

  return { solutions, isTruncated: isGraphTruncated || isRouteTruncated };
};

/** フェーズ開始時の状態のつながりを調べる */
const buildPhaseGraph = (initialGrid: Grid, panels: Panel[]) => {
  const createNode = (grid: Grid, panelInventory: PanelInventory, history: Grid[]): PhaseNode => ({
    grid,
    panelInventory,
    phaseHistory: [...history, grid],
    clearOptions: [],
    restOptions: new Map(),
  });

  const initialInventory = createPanelInventory(panels);
  const startKey = createStateKey(initialGrid, initialInventory, [], []);
  const nodes = new Map<string, PhaseNode>([
    [startKey, createNode(initialGrid, initialInventory, [])],
  ]);
  let isTruncated = false;

  // Map は走査中に追加した要素も順に回る
  for (const node of nodes.values()) {
    const { clearStates, restStates, isTruncated: isPhaseTruncated } = explorePhase(node);
    isTruncated ||= isPhaseTruncated;
    node.clearOptions = clearStates;

    for (const [key, { nextGrid, nextInventory, options }] of restStates) {
      node.restOptions.set(key, options);
      if (!nodes.has(key)) {
        nodes.set(key, createNode(nextGrid, nextInventory, node.phaseHistory));
      }
    }
  }

  return { nodes, startKey, isTruncated };
};

/** フェーズ内の配置状態 */
interface BoardState extends PlacementState {
  grid: Grid;
  panelInventory: PanelInventory;
  copyPanels: CopyPanel[];
  swapOperations: SwapOperation[];
}

/** 1フェーズ：パネルを1枚ずつ置いた状態をすべて調べ、再生結果ごとに手をまとめる */
const explorePhase = (node: PhaseNode) => {
  const evaluate = createPlayEvaluator(node);
  const clearStates: { state: BoardState; followingGrids: Grid[] }[] = [];
  const restStates = new Map<string, {
    nextGrid: Grid;
    nextInventory: PanelInventory;
    reached: { state: BoardState; followingGrids: Grid[] }[];
  }>();

  const initialState: BoardState = {
    grid: node.grid,
    panelInventory: node.panelInventory,
    copyPanels: [],
    swapOperations: [],
    parents: [],
  };
  const keyOf = (state: BoardState) =>
    createStateKey(state.grid, state.panelInventory, state.copyPanels, state.swapOperations);
  const states = new Map<string, BoardState>([[keyOf(initialState), initialState]]);

  // 置いた枚数の少ない順に回る
  for (const state of states.values()) {
    const outcome = evaluate(state);

    if (outcome.type === 'clear') {
      clearStates.push({ state, followingGrids: outcome.followingGrids });
      continue; // クリア済みの状態にパネルを足すのは余計な手
    }
    if (outcome.type === 'rest') {
      let inventory = state.panelInventory;
      for (let i = 0; i < outcome.flagCount; i++) inventory = collectPlacedFlagInInventory(inventory);
      const nextInventory = resetPanelInventory(inventory);
      const key = createStateKey(outcome.nextGrid, nextInventory, [], []);
      const entry = restStates.get(key) ?? { nextGrid: outcome.nextGrid, nextInventory, reached: [] };
      entry.reached.push({ state, followingGrids: outcome.followingGrids });
      restStates.set(key, entry);
    }

    for (const { placement, ...next } of placeNextPanel(state)) {
      const nextState: BoardState = { ...next, parents: [] };
      const key = keyOf(nextState);
      const known = states.get(key) ?? nextState;
      // 既に調べた状態でも、別の手順で着いたことは残す
      known.parents.push({ state, placement });
      states.set(key, known);
    }
  }

  const collector = createPlacementCollector();
  const toOptions = (reached: { state: BoardState; followingGrids: Grid[] }[]): PlayOption[] =>
    collectDistinctPlacements(collector, reached).map(({ item, placements }) => ({
      placements,
      phaseGrids: [
        { before: node.grid, after: item.state.grid },
        ...item.followingGrids.map((grid) => ({ before: grid, after: grid })),
      ],
    }));

  const clearOptions = toOptions(clearStates);
  const restOptions = [...restStates].map(([key, { nextGrid, nextInventory, reached }]) =>
    [key, { nextGrid, nextInventory, options: toOptions(reached) }] as const);

  return {
    clearStates: clearOptions,
    restStates: restOptions,
    isTruncated: collector.isTruncated(),
  };
};

/** 再生した結果を求める。旗・スイッチに着いたら、パネル配置なしで続きを歩く */
const createPlayEvaluator = (node: PhaseNode) => {
  const cache = new Map<string, PlayOutcome>();

  const play = (startGrid: Grid, swapOperations: SwapOperation[]): PlayOutcome => {
    const followingGrids: Grid[] = [];
    let grid = startGrid;
    let flagCount = 0;

    for (;;) {
      const { startResult, wolfResults, finalResult } = evaluateAllPaths(
        grid,
        node.phaseHistory,
        swapOperations,
        node.grid,
      );
      if (finalResult === Result.HasClearPath) return { type: 'clear', followingGrids };
      if (!startResult.nextGrid) return { type: 'none' };

      if (finalResult === Result.HasRestPath) {
        const nextGrid = createCombinedNextGrid(
          startResult, wolfResults, startResult.nextGrid, grid, swapOperations, true,
        );
        return nextGrid ? { type: 'rest', followingGrids, nextGrid, flagCount } : { type: 'none' };
      }
      if (finalResult !== Result.HasFlagPath && finalResult !== Result.HasSwitchPath) {
        return { type: 'none' };
      }

      const nextGrid = createCombinedNextGrid(startResult, wolfResults, startResult.nextGrid, grid);
      if (!nextGrid) return { type: 'none' };
      if (finalResult === Result.HasFlagPath) flagCount++;
      followingGrids.push(nextGrid);
      grid = nextGrid;
    }
  };

  return ({ grid, swapOperations }: BoardState): PlayOutcome => {
    const key = JSON.stringify([grid, swapOperations.map(({ first, second }) => [first, second])]);
    let outcome = cache.get(key);
    if (!outcome) {
      outcome = play(grid, swapOperations);
      cache.set(key, outcome);
    }
    return outcome;
  };
};

/** 開始からクリアまでの手順を、休憩の少ない順にすべて組み立てる */
const buildSolutions = (nodes: Map<string, PhaseNode>, startKey: string): ExploreResult => {
  const solutions: PhasedSolution[] = [];
  const restsToClear = countRestsToClear(nodes);
  const shortest = restsToClear.get(startKey);
  if (shortest === undefined) return { solutions, isTruncated: false };

  let stepCount = 0;
  let isTruncated = false;
  const route = new Set<string>();
  const history: Grid[] = [];

  const extend = (key: string, remainingRests: number, options: PlayOption[]): void => {
    if (isTruncated) return;
    if (++stepCount > MAX_ROUTE_STEPS) {
      isTruncated = true;
      return;
    }
    const node = nodes.get(key)!;
    route.add(key);
    history.push(node.grid);

    if (remainingRests === 0) {
      for (const option of node.clearOptions) {
        if (solutions.length >= MAX_SOLUTIONS) {
          isTruncated = true;
          break;
        }
        solutions.push(toPhasedSolution([...options, option], history));
      }
    } else {
      for (const [nextKey, restOptions] of node.restOptions) {
        if (route.has(nextKey)) continue; // 以前と同じ状態に戻るループ
        const needed = restsToClear.get(nextKey);
        if (needed === undefined || needed > remainingRests - 1) continue;
        for (const option of restOptions) extend(nextKey, remainingRests - 1, [...options, option]);
      }
    }

    route.delete(key);
    history.pop();
  };

  for (let rests = shortest; rests < nodes.size && !isTruncated; rests++) {
    extend(startKey, rests, []);
  }
  return { solutions, isTruncated };
};

/** 各状態から、クリアまでに最低何回休憩するか（クリアできない状態は含まない） */
const countRestsToClear = (nodes: Map<string, PhaseNode>): Map<string, number> => {
  const previousKeys = new Map<string, string[]>();
  for (const [key, node] of nodes) {
    for (const nextKey of node.restOptions.keys()) {
      previousKeys.set(nextKey, [...(previousKeys.get(nextKey) ?? []), key]);
    }
  }

  const counts = new Map<string, number>();
  for (const [key, node] of nodes) {
    if (node.clearOptions.length > 0) counts.set(key, 0);
  }
  for (const [key, count] of counts) {
    for (const previousKey of previousKeys.get(key) ?? []) {
      if (!counts.has(previousKey)) counts.set(previousKey, count + 1);
    }
  }
  return counts;
};

const toPhasedSolution = (options: PlayOption[], history: Grid[]): PhasedSolution => ({
  phases: options.flatMap(({ placements, phaseGrids }) =>
    phaseGrids.map((_, index) => (index === 0 ? placements : []))),
  phaseHistory: [...history],
  phaseGrids: options.flatMap(({ phaseGrids }) => phaseGrids),
});

/** placePanels の戻り値（生成パネルの有無でユニオン） */
type PlacePanelsReturn =
  | [Grid, boolean]
  | [Grid, boolean, { copyPanel: CopyPanel }];

function hasCopyPanel(
  ret: PlacePanelsReturn
): ret is [Grid, boolean, { copyPanel: CopyPanel }] {
  return ret.length === 3;
}

type PlacedState = Omit<BoardState, 'parents'> & { placement: PanelPlacement };

/** 手元のパネルを1枚置いた結果をすべて生成（Cutを置いたら貼付パネルを手元に加える） */
const placeNextPanel = (state: BoardState): PlacedState[] => {
  const placed: PlacedState[] = [];

  for (const panel of uniqueByShape([...state.panelInventory.panels, ...state.copyPanels])) {
    const isCopyPanel = panel.type === "Paste";
    const panelInventory = isCopyPanel
      ? state.panelInventory
      : placePanelInInventory(state.panelInventory, panel as Panel);
    const copyPanels = isCopyPanel
      ? state.copyPanels.filter((copyPanel) => copyPanel.id !== panel.id)
      : state.copyPanels;

    if (panel.type === "Swap") {
      for (const placement of enumerateSwapPanelPlacements(state.grid, panel)) {
        const secondPoint = placement.secondPoint!;
        const first = { row: placement.point.y, col: placement.point.x };
        const second = { row: secondPoint.y, col: secondPoint.x };
        placed.push({
          grid: applySwapPanel(state.grid, first, second),
          panelInventory,
          copyPanels,
          swapOperations: [
            ...state.swapOperations,
            { first, second, historyDepth: state.panelInventory.removedPanels.length + 1 },
          ],
          placement,
        });
      }
      continue;
    }

    for (const placement of enumerateSinglePanel(state.grid, panel)) {
      const ret = placePanels(state.grid, [placement], false) as PlacePanelsReturn;
      if (!ret[1]) continue;
      placed.push({
        grid: ret[0],
        panelInventory,
        copyPanels: hasCopyPanel(ret) ? [...copyPanels, ret[2].copyPanel] : copyPanels,
        swapOperations: state.swapOperations,
        placement,
      });
    }
  }

  return placed;
};

const enumerateSwapPanelPlacements = (
  grid: Grid,
  panel: Panel | CopyPanel,
): PanelPlacement[] => {
  const placements: PanelPlacement[] = [];

  for (let firstY = 0; firstY < grid.length; firstY++) {
    for (let firstX = 0; firstX < grid[firstY].length; firstX++) {
      const firstCell = grid[firstY][firstX];
      if (!canSelectFirstSwapTarget(firstCell)) continue;
      // 入れ替えマスは消費されるため (A,B) と (B,A) で結果が異なるが、それ以外は同じ結果になる
      const isFirstSwapCell = firstCell.type === 'SwapCell';

      for (let secondY = 0; secondY < grid.length; secondY++) {
        for (let secondX = 0; secondX < grid[secondY].length; secondX++) {
          if (firstX === secondX && firstY === secondY) continue;
          const secondCell = grid[secondY][secondX];
          if (!canSelectSecondSwapTarget(secondCell)) continue;
          if (!isFirstSwapCell) {
            // (B,A) は (A,B) と同じ結果なので片方のみ列挙
            if (secondY < firstY || (secondY === firstY && secondX < firstX)) continue;
          }

          placements.push({
            panel,
            highlight: { x: 0, y: 0 },
            point: { x: firstX, y: firstY },
            secondPoint: { x: secondX, y: secondY },
          });
        }
      }
    }
  }

  return placements;
};


/** パネルの形状キー（同形パネルはIDが違っても同じとみなす） */
const panelShapeKey = (panel: Panel | CopyPanel): string =>
  `${panel.type}:${JSON.stringify(panel.cells)}`;

/** 同形パネルはどれを使っても同じなので、先頭の1枚だけ残す */
const uniqueByShape = (panels: (Panel | CopyPanel)[]): (Panel | CopyPanel)[] => {
  const shapes = new Set<string>();
  return panels.filter((panel) => {
    const key = panelShapeKey(panel);
    if (shapes.has(key)) return false;
    shapes.add(key);
    return true;
  });
};

/**
 * 探索状態を識別するキー
 * ボード・手元のパネル・貼付パネル・入替の記録が同じなら、その先の結果も同じになる
 */
const createStateKey = (
  grid: Grid,
  panelInventory: PanelInventory,
  copyPanels: CopyPanel[],
  swapOperations: SwapOperation[],
): string => JSON.stringify({
  grid,
  availablePanels: panelInventory.panels.map(panelShapeKey).sort(),
  removedPanels: panelInventory.removedPanels
    .map(({ panel, isCollected }) => `${panelShapeKey(panel)}:${isCollected}`)
    .sort(),
  copyPanels: copyPanels.map(panelShapeKey).sort(),
  swaps: swapOperations.map(({ first, second }) => [first, second]),
});

/** パネル内の最初の配置対象セル（BlackまたはFlag）を取得 */
const findHighlightCell = (panel: Panel | CopyPanel): { x: number; y: number } | null => {
  for (let y = 0; y < panel.cells.length; y++) {
    for (let x = 0; x < panel.cells[y].length; x++) {
      const cell = panel.cells[y][x];
      switch (panel.type) {
        case "Cut":
        case "Normal":
          if (typeof cell === 'string' && cell === "Black") {
            return { x, y };
          }
          break;
        case "Flag":
          if (typeof cell === 'string' && cell === "Flag") {
            return { x, y };
          }
          break;
        case "Paste":
          if (typeof cell === 'object' && cell.type !== "Empty") {
            return { x, y };
          }
          break;
      }
    }
  }
  return null;
};

/** 1枚のパネルの全配置パターンを列挙 */
export const enumerateSinglePanel = (
  grid: Grid,
  panel: Panel | CopyPanel
): PanelPlacement[] => {
  const gridRows = grid.length;
  const gridCols = grid[0].length;

  const highlight = findHighlightCell(panel);
  if (!highlight) 
  {
    console.log(`最初のターゲットセルが見つかりませんでした: ${JSON.stringify(panel)}`);
    return [];
  }

  const placements: PanelPlacement[] = [];
  for (let gy = 0; gy < gridRows; gy++) {
    for (let gx = 0; gx < gridCols; gx++) {
      const placement: PanelPlacement = {
        panel,
        highlight: highlight,
        point: { x: gx, y: gy },
      };
      if (canPlaceSinglePanel(grid, placement)) {
        placements.push(placement);
      }
    }
  }
  return placements;
};
