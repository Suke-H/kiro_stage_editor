import { PanelPlacement } from '@/types/panel-placement';

/** 1つの結果に残す置き方の上限 */
const MAX_PLACEMENTS_PER_RESULT = 1000;

/** パネル配置の途中の状態。parents はその状態に着いた手をすべて持つ */
export interface PlacementState {
  parents: { state: PlacementState; placement: PanelPlacement }[];
}

/** 置き方。ids は「どの形をどこに置いたか」の番号を昇順に並べたもの */
interface PlacementSet {
  ids: number[];
  placements: PanelPlacement[];
}

export interface PlacementCollector {
  placementsOf: (state: PlacementState) => PlacementSet[];
  isTruncated: () => boolean;
  markTruncated: () => void;
}

/** 「どの形を、どこに」を表すキー。入れ替えは選ぶ順番が違っても同じ手とみなす */
const placementKey = ({ panel, point, secondPoint }: PanelPlacement): string => {
  const points = (secondPoint ? [point, secondPoint] : [point])
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map(({ x, y }) => `${x},${y}`);
  return `${panel.type}:${JSON.stringify(panel.cells)}@${points.join('>')}`;
};

/** 状態のつながりを逆にたどり、その状態になる置き方をすべて求める */
export const createPlacementCollector = (): PlacementCollector => {
  const idsByKey = new Map<string, number>();
  const idsByPlacement = new Map<PanelPlacement, number>();
  const setsByState = new Map<PlacementState, PlacementSet[]>();
  let truncated = false;

  const idOf = (placement: PanelPlacement): number => {
    let id = idsByPlacement.get(placement);
    if (id === undefined) {
      const key = placementKey(placement);
      id = idsByKey.get(key) ?? idsByKey.size;
      idsByKey.set(key, id);
      idsByPlacement.set(placement, id);
    }
    return id;
  };

  const placementsOf = (state: PlacementState): PlacementSet[] => {
    const known = setsByState.get(state);
    if (known) return known;
    // 何も置いていない状態
    if (state.parents.length === 0) return [{ ids: [], placements: [] }];

    // 置く順番だけが違うものは1つにまとめる
    const sets = new Map<string, PlacementSet>();
    for (const { state: parent, placement } of state.parents) {
      const id = idOf(placement);
      for (const { ids, placements } of placementsOf(parent)) {
        const nextIds = [...ids, id].sort((a, b) => a - b);
        const key = nextIds.join(',');
        if (sets.has(key)) continue;
        if (sets.size >= MAX_PLACEMENTS_PER_RESULT) {
          truncated = true;
          break;
        }
        sets.set(key, { ids: nextIds, placements: [...placements, placement] });
      }
    }
    const result = [...sets.values()];
    setsByState.set(state, result);
    return result;
  };

  return {
    placementsOf,
    isTruncated: () => truncated,
    markTruncated: () => { truncated = true; },
  };
};

/** 昇順の ids について、part が whole にすべて含まれるか */
const isIncluded = (part: number[], whole: number[]): boolean => {
  let matched = 0;
  for (const id of whole) {
    if (matched < part.length && part[matched] === id) matched++;
  }
  return matched === part.length;
};

/**
 * 同じ結果になる状態から、置き方をすべて集める
 * 省くのは、同じ置き方と、ほかの置き方に余計なパネルを足しただけのもの
 */
export const collectDistinctPlacements = <T extends { state: PlacementState }>(
  collector: PlacementCollector,
  reached: T[], // 置いた枚数の少ない順
): { item: T; placements: PanelPlacement[] }[] => {
  const kept: { item: T; ids: number[]; placements: PanelPlacement[] }[] = [];

  for (const item of reached) {
    for (const { ids, placements } of collector.placementsOf(item.state)) {
      if (kept.some((other) => isIncluded(other.ids, ids))) continue;
      if (kept.length >= MAX_PLACEMENTS_PER_RESULT) {
        collector.markTruncated();
        return kept;
      }
      kept.push({ item, ids, placements });
    }
    // 何も置かずに同じ結果になるなら、ほかはすべて余計なパネル
    if (kept[0]?.ids.length === 0) break;
  }

  return kept;
};
