import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

import { useSelector, useDispatch } from "react-redux";
import { RootState, AppDispatch } from "@/store";
import { solutionActions, solvePuzzleAsync } from "@/store/slices/solution-slice";
import { SolverPanelList } from '@/components/solver/solver-panel-list';

import { GridViewer } from "@/components/editor/grid-viewer";
import { PanelList } from "@/components/editor/panel-list";
import { SolverGridViewer } from "@/components/solver/solver-grid-viewer";
import { useState } from "react";

/** 一度に表示する解の件数 */
const DISPLAY_COUNT_STEP = 50;

const SolverPage: React.FC = () => {
  const dispatch = useDispatch<AppDispatch>();
  const [displayCount, setDisplayCount] = useState(DISPLAY_COUNT_STEP);

  const grid      = useSelector((s: RootState) => s.grid.grid);
  const panels    = useSelector((s: RootState) => s.panelList.panels);
  const solutions = useSelector((s: RootState) => s.solution.solutions);
  const isTruncated = useSelector((s: RootState) => s.solution.isTruncated);
  const status    = useSelector((s: RootState) => s.solution.status);
  const error     = useSelector((s: RootState) => s.solution.error);
  const displaySolutions = solutions.slice(0, displayCount);

  const solve = async () => {
    setDisplayCount(DISPLAY_COUNT_STEP);
    const resultAction = await dispatch(solvePuzzleAsync({ grid, panels }));
    
    if (solvePuzzleAsync.fulfilled.match(resultAction)) {
      dispatch(
        solutionActions.buildNumberGrids({
          rows: grid.length,
          cols: grid[0].length,
        }),
      );
    }
  };

  return (
    <>
      <div className="flex gap-4 flex-col md:flex-row mb-8">
        <GridViewer />
        <PanelList />
      </div>
    
      <Card className="w-full max-w-[1000px] bg-[#B3B9D1]">
        <CardHeader>
          <CardTitle>解探索モード</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            {status === 'error' && (
              <div className="text-red-500 text-center">
                <div className="mb-2">{error}</div>
                <div className="text-sm">よろしければ開発者にお伝えください</div>
              </div>
            )}
            <div className="flex justify-center">
              <Button 
                variant="secondary" 
                className="w-1/4" 
                onClick={solve}
                disabled={status === 'loading'}
              >
                {status === 'loading' ? "解を探索中..." : "Solve"}
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-8 mt-6">
            {status === 'success' && (
              <>
                {solutions.length === 0 ? (
                  <div className="text-center py-8">
                    <div className="text-gray-600 text-lg mb-2">解が見つかりませんでした</div>
                    <div className="text-sm text-gray-500">
                      パネルの配置や条件を見直してみてください
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="text-center text-sm text-gray-600 mb-4">
                      {solutions.length}個{isTruncated && "以上"}の解が見つかりました
                    </div>
                    
                    {displaySolutions.map((phasedSolution, solutionIdx) => {
                      const firstIndex = solutions
                        .slice(0, solutionIdx)
                        .reduce((total, { phases }) => total + phases.length, 0);
                      return (
                        <section key={solutionIdx} className="border-t pt-4">
                          <h3 className="text-lg font-bold mb-4">解{solutionIdx + 1}</h3>
                          <div className="flex flex-col gap-6">
                            {phasedSolution.phases.map((_, phaseIdx) => (
                              <div key={phaseIdx}>
                                <div className="text-sm mb-2">フェーズ{phaseIdx + 1}</div>
                                <div className="flex gap-6 items-start mr-8">
                                  <SolverGridViewer baseGrid={grid} index={firstIndex + phaseIdx} />
                                  <SolverPanelList solutionIndex={firstIndex + phaseIdx} />
                                </div>
                              </div>
                            ))}
                          </div>
                        </section>
                      );
                    })}

                    {solutions.length > displayCount && (
                      <div className="flex justify-center">
                        <Button
                          variant="secondary"
                          onClick={() => setDisplayCount((count) => count + DISPLAY_COUNT_STEP)}
                        >
                          さらに表示（残り{solutions.length - displayCount}個）
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>

        </CardContent>
      </Card>
    </>
  );
};

export default SolverPage;
