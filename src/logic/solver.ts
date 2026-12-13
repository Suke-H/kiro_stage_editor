import { Grid } from '@/types/grid';
import { Panel } from '@/types/panel';
import { PanelPlacement, PhasedSolution } from '@/types/panel-placement';
import { exploreSolutions, exploreSolutionsWithStatus, ExploreResult } from './solution-explorer';


/** 最初の解 */
export const solveSingle = (
  initialGrid: Grid,
  panels: Panel[],
): PanelPlacement[] | null => {
  const sols = exploreSolutions({
    initialGrid, panels, findAll: false
  });
  return sols.length ? sols[0].phases[0] : null;
};

/** すべての解 */
export const solveAll = (
  initialGrid: Grid,
  panels: Panel[],
): PanelPlacement[][] => {
  const sols = exploreSolutions({
    initialGrid, panels, findAll: true
  });
  // Rest 無しなら各解は 1 フェーズになるので先頭を返す
  return sols.map(s => s.phases[0]);
};

/** 全探索 */
export const solveAllWithRest = (
  initialGrid: Grid,
  panels: Panel[],
): PhasedSolution[] => {
  return exploreSolutions({
    initialGrid, panels,  findAll: true
  });
};

/** API レスポンス形式 */
export type SolveResponse = ExploreResult;

/** パズル解法（フェーズ数、パネル数の少ない順にすべての解を返す） */
export const solvePuzzle = (
  grid: Grid,
  panels: Panel[],
): SolveResponse => exploreSolutionsWithStatus({ initialGrid: grid, panels });
