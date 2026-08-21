/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
import { isNonEmptyArray } from '../../../../base/common/arrays.js';
import { CancelablePromise, createCancelablePromise, disposableTimeout } from '../../../../base/common/async.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';
import { Disposable, DisposableStore, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { basename } from '../../../../base/common/resources.js';
import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { Range } from '../../../common/core/range.js';
import { CodeActionTriggerType } from '../../../common/languages.js';
import { IModelDecoration } from '../../../common/model.js';
import { ILanguageFeaturesService } from '../../../common/services/languageFeatures.js';
import { IMarkerDecorationsService } from '../../../common/services/markerDecorations.js';
import { ApplyCodeActionReason, getCodeActions, quickFixCommandId } from '../../codeAction/browser/codeAction.js';
import { CodeActionController } from '../../codeAction/browser/codeActionController.js';
import { CodeActionKind, CodeActionSet, CodeActionTrigger, CodeActionTriggerSource } from '../../codeAction/common/types.js';
import { MarkerController, NextMarkerAction } from '../../gotoError/browser/gotoError.js';
import { HoverAnchor, HoverAnchorType, IEditorHoverParticipant, IEditorHoverRenderContext, IHoverPart, IRenderedHoverPart, IRenderedHoverParts, RenderedHoverParts } from './hoverTypes.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IMenuService, MenuId, MenuItemAction } from '../../../../platform/actions/common/actions.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { ITextEditorOptions } from '../../../../platform/editor/common/editor.js';
import { IMarker, IMarkerData, MarkerSeverity } from '../../../../platform/markers/common/markers.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { Progress } from '../../../../platform/progress/common/progress.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { Codicon } from '../../../../base/common/codicons.js';

const $ = dom.$;

export class MarkerHover implements IHoverPart {

	constructor(
		public readonly owner: IEditorHoverParticipant<MarkerHover>,
		public readonly range: Range,
		public readonly marker: IMarker,
	) { }

	public isValidForHoverAnchor(anchor: HoverAnchor): boolean {
		return (
			anchor.type === HoverAnchorType.Range
			&& this.range.startColumn <= anchor.range.startColumn
			&& this.range.endColumn >= anchor.range.endColumn
		);
	}
}

const markerCodeActionTrigger: CodeActionTrigger = {
	type: CodeActionTriggerType.Invoke,
	filter: { include: CodeActionKind.QuickFix },
	triggerAction: CodeActionTriggerSource.QuickFixHover
};

export class MarkerHoverParticipant implements IEditorHoverParticipant<MarkerHover> {

	public readonly hoverOrdinal: number = 1;

	private recentMarkerCodeActionsInfo: { marker: IMarker; hasCodeActions: boolean } | undefined = undefined;

	constructor(
		private readonly _editor: ICodeEditor,
		@IMarkerDecorationsService private readonly _markerDecorationsService: IMarkerDecorationsService,
		@IOpenerService private readonly _openerService: IOpenerService,
		@ILanguageFeaturesService private readonly _languageFeaturesService: ILanguageFeaturesService,
		@IMenuService private readonly _menuService: IMenuService,
		@IContextKeyService private readonly _contextKeyService: IContextKeyService,
	) { }

	public computeSync(anchor: HoverAnchor, lineDecorations: IModelDecoration[]): MarkerHover[] {
		if (!this._editor.hasModel() || anchor.type !== HoverAnchorType.Range && !anchor.supportsMarkerHover) {
			consoleObservableLogger.debug(`>>> Entering computeSync(anchor=${anchor},lineDecorations=${lineDecorations})`);
			consoleObservableLogger.debug(`<<< Exiting computeSync(anchor=${anchor},lineDecorations=${lineDecorations})`);
			return [];
		}

		const model = this._editor.getModel();
		consoleObservableLogger.debug(`computeSync(anchor=${anchor},lineDecorations=${lineDecorations}): model → ${model}`);
		const anchorRange = anchor.range;
		if (!model.isValidRange(anchor.range)) {
			return [];
		}
		const lineNumber = anchorRange.startLineNumber;
		const maxColumn = model.getLineMaxColumn(lineNumber);
		consoleObservableLogger.debug(`computeSync(anchor=${anchor},lineDecorations=${lineDecorations}): maxColumn → ${maxColumn}`);
		const result: MarkerHover[] = [];
		for (const d of lineDecorations) {
			const startColumn = (d.range.startLineNumber === lineNumber) ? d.range.startColumn : 1;
			consoleObservableLogger.debug(`computeSync(anchor=${anchor},lineDecorations=${lineDecorations}): startColumn → ${startColumn}`);
			const endColumn = (d.range.endLineNumber === lineNumber) ? d.range.endColumn : maxColumn;
			consoleObservableLogger.debug(`computeSync(anchor=${anchor},lineDecorations=${lineDecorations}): endColumn → ${endColumn}`);

			const marker = this._markerDecorationsService.getMarker(model.uri, d);
			consoleObservableLogger.debug(`computeSync(anchor=${anchor},lineDecorations=${lineDecorations}): marker → ${marker}`);
			if (!marker) {
				continue;
			}

			const range = new Range(anchor.range.startLineNumber, startColumn, anchor.range.startLineNumber, endColumn);
			consoleObservableLogger.debug(`computeSync(anchor=${anchor},lineDecorations=${lineDecorations}): range → ${range}`);
			result.push(new MarkerHover(this, range, marker));
		}

		return result;
	}

	public renderHoverParts(context: IEditorHoverRenderContext, hoverParts: MarkerHover[]): IRenderedHoverParts<MarkerHover> {
		if (!hoverParts.length) {
			consoleObservableLogger.debug(`>>> Entering renderHoverParts(context=${context},hoverParts=${hoverParts})`);
			return new RenderedHoverParts([]);
		}
		const renderedHoverParts: IRenderedHoverPart<MarkerHover>[] = [];
		hoverParts.forEach(hoverPart => {
			const renderedMarkerHover = this._renderMarkerHover(hoverPart);
			consoleObservableLogger.debug(`renderHoverParts(context=${context},hoverParts=${hoverParts}): renderedMarkerHover → ${renderedMarkerHover}`);
			context.fragment.appendChild(renderedMarkerHover.hoverElement);
			renderedHoverParts.push(renderedMarkerHover);
		});
		const markerHoverForStatusbar = hoverParts.length === 1 ? hoverParts[0] : hoverParts.sort((a, b) => MarkerSeverity.compare(a.marker.severity, b.marker.severity))[0];
		consoleObservableLogger.debug(`renderHoverParts(context=${context},hoverParts=${hoverParts}): markerHoverForStatusbar → ${markerHoverForStatusbar}`);
		const disposables = this._renderMarkerStatusbar(context, markerHoverForStatusbar);
		consoleObservableLogger.debug(`renderHoverParts(context=${context},hoverParts=${hoverParts}): disposables → ${disposables}`);
		return new RenderedHoverParts(renderedHoverParts, disposables);
	}

	public getAccessibleContent(hoverPart: MarkerHover): string {
		consoleObservableLogger.debug(`>>> Entering getAccessibleContent(hoverPart=${hoverPart})`);
		const { marker } = hoverPart;
		const relatedInformation = isNonEmptyArray(marker.relatedInformation)
			? marker.relatedInformation.map(related => `${basename(related.resource)}(${related.startLineNumber}, ${related.startColumn}): ${related.message}`).join('\n')
			: undefined;
		consoleObservableLogger.debug(`getAccessibleContent(hoverPart=${hoverPart}): relatedInformation → ${relatedInformation}`);
		return [marker.message, relatedInformation].filter(value => !!value).join('\n');
	}

	private _renderMarkerHover(markerHover: MarkerHover): IRenderedHoverPart<MarkerHover> {
		const disposables: DisposableStore = new DisposableStore();
		const hoverElement = $('div.hover-row');
		consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): hoverElement → ${hoverElement}`);
		const markerElement = dom.append(hoverElement, $('div.marker.hover-contents'));
		consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): markerElement → ${markerElement}`);
		const { source, message, code, relatedInformation } = markerHover.marker;

		this._editor.applyFontInfo(markerElement);
		const messageElement = dom.append(markerElement, $('span'));
		messageElement.style.whiteSpace = 'pre-wrap';
		messageElement.innerText = message;
		consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): messageElement.innerText → ${messageElement.innerText}`);

		if (source || code) {
			consoleObservableLogger.debug(`>>> Entering _renderMarkerHover(markerHover=${markerHover})`);
			// Code has link
			if (code && typeof code !== 'string') {
				const sourceAndCodeElement = $('span');
				consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): sourceAndCodeElement → ${sourceAndCodeElement}`);
				if (source) {
					const sourceElement = dom.append(sourceAndCodeElement, $('span'));
					consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): sourceElement → ${sourceElement}`);
					sourceElement.innerText = source;
				}
				const codeLink = dom.append(sourceAndCodeElement, $('a.code-link'));
				consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): codeLink → ${codeLink}`);
				codeLink.setAttribute('href', code.target.toString(true));

				disposables.add(dom.addDisposableListener(codeLink, 'click', (e) => {
					this._openerService.open(code.target);
					e.preventDefault();
					e.stopPropagation();
				}));

				const codeElement = dom.append(codeLink, $('span'));
				consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): codeElement → ${codeElement}`);
				codeElement.innerText = code.value;

				consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): codeElement.innerText → ${codeElement.innerText}`);
				const detailsElement = dom.append(markerElement, sourceAndCodeElement);
				detailsElement.style.opacity = '0.6';
				detailsElement.style.paddingLeft = '6px';
			} else {
				const detailsElement = dom.append(markerElement, $('span'));
				consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): detailsElement → ${detailsElement}`);
				detailsElement.style.opacity = '0.6';
				detailsElement.style.paddingLeft = '6px';
				detailsElement.innerText = source && code ? `${source}(${code})` : source ? source : `(${code})`;
			consoleObservableLogger.error(`Exception in _renderMarkerHover(markerHover=${markerHover}): ${(onUnexpectedError as Error).message}`, onUnexpectedError);
			consoleObservableLogger.debug(`<<< Exiting _renderMarkerHover(markerHover=${markerHover})`);
			}
		}

		if (isNonEmptyArray(relatedInformation)) {
			for (const { message, resource, startLineNumber, startColumn } of relatedInformation) {
				const relatedInfoContainer = dom.append(markerElement, $('div'));
				consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): relatedInfoContainer → ${relatedInfoContainer}`);
				relatedInfoContainer.style.marginTop = '8px';
				const a = dom.append(relatedInfoContainer, $('a'));
				consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): a → ${a}`);
				a.innerText = `${basename(resource)}(${startLineNumber}, ${startColumn}): `;
				a.style.cursor = 'pointer';
				disposables.add(dom.addDisposableListener(a, 'click', (e) => {
					e.stopPropagation();
					e.preventDefault();
					if (this._openerService) {
						const editorOptions: ITextEditorOptions = { selection: { startLineNumber, startColumn } };
						this._openerService.open(resource, {
							fromUserGesture: true,
							editorOptions
						}).catch(onUnexpectedError);
					}
				}));
				const messageElement = dom.append<HTMLAnchorElement>(relatedInfoContainer, $('span'));
				consoleObservableLogger.debug(`_renderMarkerHover(markerHover=${markerHover}): messageElement → ${messageElement}`);
				messageElement.innerText = message;
				this._editor.applyFontInfo(messageElement);
			}
		}

		const renderedHoverPart: IRenderedHoverPart<MarkerHover> = {
			hoverPart: markerHover,
			hoverElement,
			dispose: () => disposables.dispose()
		};
		return renderedHoverPart;
	}

	private _renderMarkerStatusbar(context: IEditorHoverRenderContext, markerHover: MarkerHover): IDisposable {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_renderMarkerStatusbar(context=${context},markerHover=${markerHover}): disposables → ${disposables}`);
		if (markerHover.marker.severity === MarkerSeverity.Error || markerHover.marker.severity === MarkerSeverity.Warning || markerHover.marker.severity === MarkerSeverity.Info) {
			consoleObservableLogger.debug(`>>> Entering _renderMarkerStatusbar(context=${context},markerHover=${markerHover})`);
			const markerController = MarkerController.get(this._editor);
			if (markerController) {
				consoleObservableLogger.debug(`_renderMarkerStatusbar(context=${context},markerHover=${markerHover}): markerController → ${markerController}`);
				context.statusBar.addAction({
					label: nls.localize('view problem', "View Problem"),
					commandId: NextMarkerAction.ID,
					run: () => {
						context.hide();
						markerController.showAtMarker(markerHover.marker);
						this._editor.focus();
					}
				});
			consoleObservableLogger.debug(`<<< Exiting _renderMarkerStatusbar(context=${context},markerHover=${markerHover})`);
			}
		}

		// Menu-contributed actions (e.g. fix with inline chat)
		const menuActions: MenuItemAction[] = [];
		for (const [, actions] of this._menuService.getMenuActions(MenuId.MarkerHoverStatusBar, this._contextKeyService)) {
			for (const action of actions) {
				if (action instanceof MenuItemAction && action.enabled) {
					menuActions.push(action);
				}
			}
		}
		const renderMenuActions = () => {
			consoleObservableLogger.debug('>>> Entering renderMenuActions()');
			for (const action of menuActions) {
				context.statusBar.addAction({
					label: action.label,
					commandId: action.id,
					iconClass: action.class,
					run: () => {
						context.hide();
						this._editor.setSelection(Range.lift(markerHover.range));
						action.run();
						consoleObservableLogger.debug('<<< Exiting renderMenuActions()');
					}
				});
			}
		};

		if (!this._editor.getOption(EditorOption.readOnly)) {
			const quickfixPlaceholderElement = context.statusBar.append($('div'));
			consoleObservableLogger.debug(`_renderMarkerStatusbar(context=${context},markerHover=${markerHover}): quickfixPlaceholderElement → ${quickfixPlaceholderElement}`);
			if (this.recentMarkerCodeActionsInfo) {
				if (IMarkerData.makeKey(this.recentMarkerCodeActionsInfo.marker) === IMarkerData.makeKey(markerHover.marker)) {
					if (!this.recentMarkerCodeActionsInfo.hasCodeActions) {
						if (menuActions.length === 0) {
							quickfixPlaceholderElement.textContent = nls.localize('noQuickFixes', "No quick fixes available");
						}
					}
				} else {
					this.recentMarkerCodeActionsInfo = undefined;
				}
			}
			const updatePlaceholderDisposable = this.recentMarkerCodeActionsInfo && !this.recentMarkerCodeActionsInfo.hasCodeActions ? Disposable.None : disposableTimeout(() => quickfixPlaceholderElement.textContent = nls.localize('checkingForQuickFixes', "Checking for quick fixes..."), 200, disposables);
			consoleObservableLogger.debug(`_renderMarkerStatusbar(context=${context},markerHover=${markerHover}): updatePlaceholderDisposable → ${updatePlaceholderDisposable}`);
			consoleObservableLogger.debug(`_renderMarkerStatusbar(context=${context},markerHover=${markerHover}): this.recentMarkerCodeActionsInfo → ${this.recentMarkerCodeActionsInfo}`);
			if (!quickfixPlaceholderElement.textContent) {
				// Have some content in here to avoid flickering
				quickfixPlaceholderElement.textContent = String.fromCharCode(0xA0); // &nbsp;
			}
			const codeActionsPromise = this.getCodeActions(markerHover.marker);
			consoleObservableLogger.debug(`_renderMarkerStatusbar(context=${context},markerHover=${markerHover}): codeActionsPromise → ${codeActionsPromise}`);
			disposables.add(toDisposable(() => codeActionsPromise.cancel()));
			codeActionsPromise.then(actions => {
				updatePlaceholderDisposable.dispose();
				this.recentMarkerCodeActionsInfo = { marker: markerHover.marker, hasCodeActions: actions.validActions.length > 0 };

				if (!this.recentMarkerCodeActionsInfo.hasCodeActions) {
					actions.dispose();
					if (menuActions.length === 0) {
						quickfixPlaceholderElement.textContent = nls.localize('noQuickFixes', "No quick fixes available");
					} else {
						quickfixPlaceholderElement.style.display = 'none';
					}
					renderMenuActions();
					return;
				}
				quickfixPlaceholderElement.style.display = 'none';

				let showing = false;
				consoleObservableLogger.debug(`_renderMarkerStatusbar(context=${context},markerHover=${markerHover}): showing → ${showing}`);
				disposables.add(toDisposable(() => {
					if (!showing) {
						actions.dispose();
					}
				}));

				context.statusBar.addAction({
					label: nls.localize('quick fixes', "Quick Fix..."),
					commandId: quickFixCommandId,
					run: (target) => {
						showing = true;
						const controller = CodeActionController.get(this._editor);
						const elementPosition = dom.getDomNodePagePosition(target);
						controller?.showCodeActions(markerCodeActionTrigger, actions, {
							x: elementPosition.left,
							y: elementPosition.top,
							width: elementPosition.width,
							height: elementPosition.height
						});
					}
				});

				const aiCodeAction = actions.validActions.find(action => action.action.isAI);
				consoleObservableLogger.debug(`_renderMarkerStatusbar(context=${context},markerHover=${markerHover}): aiCodeAction → ${aiCodeAction}`);
				if (aiCodeAction) {
					context.statusBar.addAction({
						label: aiCodeAction.action.title,
						commandId: aiCodeAction.action.command?.id ?? '',
						iconClass: ThemeIcon.asClassName(Codicon.sparkle),
						run: () => {
							const controller = CodeActionController.get(this._editor);
							controller?.applyCodeAction(aiCodeAction, false, false, ApplyCodeActionReason.FromProblemsHover);
						}
					});
				} else {
					// Only show menu-contributed actions (e.g. inline chat Fix) when there
					// is no AI code action, to avoid duplicate Fix entry points.
					renderMenuActions();
				}

				// Notify that the contents have changed given we added
				// actions to the hover
				// https://github.com/microsoft/vscode/issues/250424
				context.onContentsChanged();

			}, onUnexpectedError);
		} else {
			renderMenuActions();
		}

		return disposables;
	}

	private getCodeActions(marker: IMarker): CancelablePromise<CodeActionSet> {
		consoleObservableLogger.debug(`>>> Entering getCodeActions(marker=${marker})`);
		return createCancelablePromise(cancellationToken => {
			return getCodeActions(
				this._languageFeaturesService.codeActionProvider,
				this._editor.getModel()!,
				new Range(marker.startLineNumber, marker.startColumn, marker.endLineNumber, marker.endColumn),
				markerCodeActionTrigger,
				Progress.None,
				cancellationToken);
		});
		consoleObservableLogger.debug(`<<< Exiting getCodeActions(marker=${marker})`);
	}
}
