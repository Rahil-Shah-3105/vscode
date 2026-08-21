consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { IModelDeltaDecoration } from '../../../../../../editor/common/model.js';
import { ModelDecorationOptions } from '../../../../../../editor/common/model/textModel.js';
import { FindDecorations } from '../../../../../../editor/contrib/find/browser/findDecorations.js';
import { Range } from '../../../../../../editor/common/core/range.js';
import { overviewRulerSelectionHighlightForeground, overviewRulerFindMatchForeground } from '../../../../../../platform/theme/common/colorRegistry.js';
import { CellFindMatchWithIndex, ICellModelDecorations, ICellModelDeltaDecorations, ICellViewModel, INotebookDeltaDecoration, INotebookEditor, NotebookOverviewRulerLane, } from '../../notebookBrowser.js';

export class FindMatchDecorationModel extends Disposable {
	private _allMatchesDecorations: ICellModelDecorations[] = [];
	private _currentMatchCellDecorations: string[] = [];
	private _allMatchesCellDecorations: string[] = [];
	private _currentMatchDecorations: { kind: 'input'; decorations: ICellModelDecorations[] } | { kind: 'output'; index: number } | null = null;

	constructor(
		private readonly _notebookEditor: INotebookEditor,
		private readonly ownerID: string,
	) {
		super();
	}

	public get currentMatchDecorations() {
		consoleObservableLogger.debug('>>> Entering currentMatchDecorations()');
		consoleObservableLogger.debug('<<< Exiting currentMatchDecorations()');
		return this._currentMatchDecorations;
	}

	private clearDecorations() {
		consoleObservableLogger.debug('>>> Entering clearDecorations()');
		this.clearCurrentFindMatchDecoration();
		this.setAllFindMatchesDecorations([]);
		consoleObservableLogger.debug('<<< Exiting clearDecorations()');
	}


	public async highlightCurrentFindMatchDecorationInCell(cell: ICellViewModel, cellRange: Range): Promise<number | null> {

		this.clearCurrentFindMatchDecoration();

		// match is an editor FindMatch, we update find match decoration in the editor
		// we will highlight the match in the webview
		this._notebookEditor.changeModelDecorations(accessor => {
			consoleObservableLogger.debug(`>>> Entering highlightCurrentFindMatchDecorationInCell(cell=${cell},cellRange=${cellRange})`);
			const findMatchesOptions: ModelDecorationOptions = FindDecorations._CURRENT_FIND_MATCH_DECORATION;

			const decorations: IModelDeltaDecoration[] = [
				{ range: cellRange, options: findMatchesOptions }
			];
			const deltaDecoration: ICellModelDeltaDecorations = {
				ownerId: cell.handle,
				decorations: decorations
			};

			this._currentMatchDecorations = {
				kind: 'input',
				decorations: accessor.deltaDecorations(this._currentMatchDecorations?.kind === 'input' ? this._currentMatchDecorations.decorations : [], [deltaDecoration])
			};
		});

		this._currentMatchCellDecorations = this._notebookEditor.deltaCellDecorations(this._currentMatchCellDecorations, [{
			handle: cell.handle,
			options: {
				overviewRuler: {
					color: overviewRulerSelectionHighlightForeground,
					modelRanges: [cellRange],
					includeOutput: false,
					position: NotebookOverviewRulerLane.Center
				}
			}
		}]);

		consoleObservableLogger.debug(`highlightCurrentFindMatchDecorationInCell(cell=${cell},cellRange=${cellRange}): this._currentMatchDecorations → ${this._currentMatchDecorations}`);
		return null;
	}

	public async highlightCurrentFindMatchDecorationInWebview(cell: ICellViewModel, index: number): Promise<number | null> {
	consoleObservableLogger.debug(`>>> Entering highlightCurrentFindMatchDecorationInWebview(cell=${cell},index=${index})`);

		this.clearCurrentFindMatchDecoration();

		const offset = await this._notebookEditor.findHighlightCurrent(index, this.ownerID);
		consoleObservableLogger.debug(`highlightCurrentFindMatchDecorationInWebview(cell=${cell},index=${index}): offset → ${offset}`);
		this._currentMatchDecorations = { kind: 'output', index: index };

		this._currentMatchCellDecorations = this._notebookEditor.deltaCellDecorations(this._currentMatchCellDecorations, [{
			handle: cell.handle,
			options: {
				overviewRuler: {
					color: overviewRulerSelectionHighlightForeground,
					modelRanges: [],
					includeOutput: true,
					position: NotebookOverviewRulerLane.Center
				}
			}
		} satisfies INotebookDeltaDecoration]);

		consoleObservableLogger.debug(`highlightCurrentFindMatchDecorationInWebview(cell=${cell},index=${index}): this._currentMatchDecorations → ${this._currentMatchDecorations}`);
		return offset;
	}

	public clearCurrentFindMatchDecoration() {
		consoleObservableLogger.debug('>>> Entering clearCurrentFindMatchDecoration()');
		if (this._currentMatchDecorations?.kind === 'input') {
			this._notebookEditor.changeModelDecorations(accessor => {
				accessor.deltaDecorations(this._currentMatchDecorations?.kind === 'input' ? this._currentMatchDecorations.decorations : [], []);
				this._currentMatchDecorations = null;
			});
		} else if (this._currentMatchDecorations?.kind === 'output') {
			consoleObservableLogger.debug(`clearCurrentFindMatchDecoration(): this._currentMatchDecorations → ${this._currentMatchDecorations}`);
			this._notebookEditor.findUnHighlightCurrent(this._currentMatchDecorations.index, this.ownerID);
		}

		this._currentMatchCellDecorations = this._notebookEditor.deltaCellDecorations(this._currentMatchCellDecorations, []);
		consoleObservableLogger.debug('<<< Exiting clearCurrentFindMatchDecoration()');
	}

	public setAllFindMatchesDecorations(cellFindMatches: CellFindMatchWithIndex[]) {
		consoleObservableLogger.debug(`>>> Entering setAllFindMatchesDecorations(cellFindMatches=${cellFindMatches})`);
		this._notebookEditor.changeModelDecorations((accessor) => {

			const findMatchesOptions: ModelDecorationOptions = FindDecorations._FIND_MATCH_DECORATION;

			const deltaDecorations: ICellModelDeltaDecorations[] = cellFindMatches.map(cellFindMatch => {
				// Find matches
				const newFindMatchesDecorations: IModelDeltaDecoration[] = new Array<IModelDeltaDecoration>(cellFindMatch.contentMatches.length);
				for (let i = 0; i < cellFindMatch.contentMatches.length; i++) {
					newFindMatchesDecorations[i] = {
						range: cellFindMatch.contentMatches[i].range,
						options: findMatchesOptions
					};
				}

				return { ownerId: cellFindMatch.cell.handle, decorations: newFindMatchesDecorations };
			});

			this._allMatchesDecorations = accessor.deltaDecorations(this._allMatchesDecorations, deltaDecorations);
		});

		this._allMatchesCellDecorations = this._notebookEditor.deltaCellDecorations(this._allMatchesCellDecorations, cellFindMatches.map(cellFindMatch => {
			return {
				ownerId: cellFindMatch.cell.handle,
				handle: cellFindMatch.cell.handle,
				options: {
					overviewRuler: {
						color: overviewRulerFindMatchForeground,
						modelRanges: cellFindMatch.contentMatches.map(match => match.range),
						includeOutput: cellFindMatch.webviewMatches.length > 0,
						position: NotebookOverviewRulerLane.Center
					}
				}
			};
		}));
		consoleObservableLogger.debug(`<<< Exiting setAllFindMatchesDecorations(cellFindMatches=${cellFindMatches})`);
	}

	stopWebviewFind() {
		consoleObservableLogger.debug('>>> Entering stopWebviewFind()');
		this._notebookEditor.findStop(this.ownerID);
		consoleObservableLogger.debug('<<< Exiting stopWebviewFind()');
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.clearDecorations();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

}
