/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createCancelablePromise, CancelablePromise, RunOnceScheduler } from '../../../../base/common/async.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';
import { MarkdownString } from '../../../../base/common/htmlContent.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import * as platform from '../../../../base/common/platform.js';
import * as resources from '../../../../base/common/resources.js';
import { StopWatch } from '../../../../base/common/stopwatch.js';
import { URI } from '../../../../base/common/uri.js';
import './links.css';
import { ICodeEditor, MouseTargetType } from '../../../browser/editorBrowser.js';
import { EditorAction, EditorContributionInstantiation, registerEditorAction, registerEditorContribution, ServicesAccessor } from '../../../browser/editorExtensions.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { Position } from '../../../common/core/position.js';
import { IEditorContribution } from '../../../common/editorCommon.js';
import { LanguageFeatureRegistry } from '../../../common/languageFeatureRegistry.js';
import { LinkProvider } from '../../../common/languages.js';
import { IModelDecorationsChangeAccessor, IModelDeltaDecoration, TrackedRangeStickiness } from '../../../common/model.js';
import { ModelDecorationOptions } from '../../../common/model/textModel.js';
import { IFeatureDebounceInformation, ILanguageFeatureDebounceService } from '../../../common/services/languageFeatureDebounce.js';
import { ILanguageFeaturesService } from '../../../common/services/languageFeatures.js';
import { ClickLinkGesture, ClickLinkKeyboardEvent, ClickLinkMouseEvent } from '../../gotoSymbol/browser/link/clickLinkGesture.js';
import { getLinks, Link, LinksList } from './getLinks.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';

export class LinkDetector extends Disposable implements IEditorContribution {

	public static readonly ID: string = 'editor.linkDetector';

	public static get(editor: ICodeEditor): LinkDetector | null {
		consoleObservableLogger.debug(`>>> Entering get(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting get(editor=${editor})`);
		return editor.getContribution<LinkDetector>(LinkDetector.ID);
	}

	private readonly providers: LanguageFeatureRegistry<LinkProvider>;
	private readonly debounceInformation: IFeatureDebounceInformation;
	private readonly computeLinks: RunOnceScheduler;
	private computePromise: CancelablePromise<LinksList> | null;
	private activeLinksList: LinksList | null;
	private activeLinkDecorationId: string | null;
	private currentOccurrences: { [decorationId: string]: LinkOccurrence };

	constructor(
		private readonly editor: ICodeEditor,
		@IOpenerService private readonly openerService: IOpenerService,
		@INotificationService private readonly notificationService: INotificationService,
		@ILanguageFeaturesService private readonly languageFeaturesService: ILanguageFeaturesService,
		@ILanguageFeatureDebounceService languageFeatureDebounceService: ILanguageFeatureDebounceService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor},openerService=${openerService},notificationService=${notificationService},languageFeaturesService=${languageFeaturesService},languageFeatureDebounceService=${languageFeatureDebounceService})`);

		this.providers = this.languageFeaturesService.linkProvider;
		this.debounceInformation = languageFeatureDebounceService.for(this.providers, 'Links', { min: 1000, max: 4000 });
		this.computeLinks = this._register(new RunOnceScheduler(() => this.computeLinksNow(), 1000));
		this.computePromise = null;
		this.activeLinksList = null;
		consoleObservableLogger.debug(`constructor(editor=${editor},openerService=${openerService},notificationService=${notificationService},languageFeaturesService=${languageFeaturesService},languageFeatureDebounceService=${languageFeatureDebounceService}): this.providers → ${this.providers}`);
		this.currentOccurrences = {};
		this.activeLinkDecorationId = null;

		const clickLinkGesture = this._register(new ClickLinkGesture(editor));
		consoleObservableLogger.debug(`constructor(editor=${editor},openerService=${openerService},notificationService=${notificationService},languageFeaturesService=${languageFeaturesService},languageFeatureDebounceService=${languageFeatureDebounceService}): clickLinkGesture → ${clickLinkGesture}`);
		consoleObservableLogger.debug(`constructor(editor=${editor},openerService=${openerService},notificationService=${notificationService},languageFeaturesService=${languageFeaturesService},languageFeatureDebounceService=${languageFeatureDebounceService}): this.computePromise → ${this.computePromise}`);

		this._register(clickLinkGesture.onMouseMoveOrRelevantKeyDown(([mouseEvent, keyboardEvent]) => {
			this._onEditorMouseMove(mouseEvent, keyboardEvent);
			consoleObservableLogger.debug(`constructor(editor=${editor},openerService=${openerService},notificationService=${notificationService},languageFeaturesService=${languageFeaturesService},languageFeatureDebounceService=${languageFeatureDebounceService}): this.activeLinksList → ${this.activeLinksList}`);
		}));
		this._register(clickLinkGesture.onExecute((e) => {
			consoleObservableLogger.debug(`constructor(editor=${editor},openerService=${openerService},notificationService=${notificationService},languageFeaturesService=${languageFeaturesService},languageFeatureDebounceService=${languageFeatureDebounceService}): this.currentOccurrences → ${this.currentOccurrences}`);
			this.onEditorMouseUp(e);
		}));
		this._register(clickLinkGesture.onCancel((e) => {
			consoleObservableLogger.debug(`constructor(editor=${editor},openerService=${openerService},notificationService=${notificationService},languageFeaturesService=${languageFeaturesService},languageFeatureDebounceService=${languageFeatureDebounceService}): this.activeLinkDecorationId → ${this.activeLinkDecorationId}`);
			this.cleanUpActiveLinkDecoration();
		}));
		this._register(editor.onDidChangeConfiguration((e) => {
			if (!e.hasChanged(EditorOption.links)) {
				return;
			}
			// Remove any links (for the getting disabled case)
			this.updateDecorations([]);

			// Stop any computation (for the getting disabled case)
			this.stop();

			// Start computing (for the getting enabled case)
			this.computeLinks.schedule(0);
		}));
		this._register(editor.onDidChangeModelContent((e) => {
			if (!this.editor.hasModel()) {
				return;
			}
			this.computeLinks.schedule(this.debounceInformation.get(this.editor.getModel()));
		}));
		this._register(editor.onDidChangeModel((e) => {
			this.currentOccurrences = {};
			this.activeLinkDecorationId = null;
			this.stop();
			this.computeLinks.schedule(0);
		}));
		this._register(editor.onDidChangeModelLanguage((e) => {
			this.stop();
			this.computeLinks.schedule(0);
		}));
		this._register(this.providers.onDidChange((e) => {
			this.stop();
			this.computeLinks.schedule(0);
		}));

		this.computeLinks.schedule(0);
		consoleObservableLogger.debug(`constructor(link=${link},decorationId=${decorationId}): this.link → ${this.link}`);
	}

	private async computeLinksNow(): Promise<void> {
		if (!this.editor.hasModel() || !this.editor.getOption(EditorOption.links)) {
			consoleObservableLogger.debug('>>> Entering computeLinksNow()');
			consoleObservableLogger.error('Exception in computeLinksNow():', (err as Error).message, err);
			return;
		}

		const model = this.editor.getModel();
		consoleObservableLogger.debug(`computeLinksNow(): model → ${model}`);

		if (model.isTooLargeForSyncing()) {
			return;
		}

		if (!this.providers.has(model)) {
			return;
		}

		if (this.activeLinksList) {
			this.activeLinksList.dispose();
			this.activeLinksList = null;
		}

		consoleObservableLogger.debug(`computeLinksNow(): this.activeLinksList → ${this.activeLinksList}`);
		this.computePromise = createCancelablePromise(token => getLinks(this.providers, model, token));
		try {
			const sw = new StopWatch(false);
			consoleObservableLogger.debug(`computeLinksNow(): sw → ${sw}`);
			this.activeLinksList = await this.computePromise;
			this.debounceInformation.update(model, sw.elapsed());
			if (model.isDisposed()) {
				return;
			}
			this.updateDecorations(this.activeLinksList.links);
		} catch (err) {
			onUnexpectedError(err);
		} finally {
			this.computePromise = null;
			consoleObservableLogger.debug(`computeLinksNow(): this.computePromise → ${this.computePromise}`);
		}
	}

	private updateDecorations(links: Link[]): void {
		const useMetaKey = (this.editor.getOption(EditorOption.multiCursorModifier) === 'altKey');
		consoleObservableLogger.debug(`updateDecorations(links=${links}): useMetaKey → ${useMetaKey}`);
		const oldDecorations: string[] = [];
		const keys = Object.keys(this.currentOccurrences);
		consoleObservableLogger.debug(`updateDecorations(links=${links}): keys → ${keys}`);
		for (const decorationId of keys) {
			consoleObservableLogger.debug(`>>> Entering updateDecorations(links=${links})`);
			const occurence = this.currentOccurrences[decorationId];
			oldDecorations.push(occurence.decorationId);
		}

		const newDecorations: IModelDeltaDecoration[] = [];
		if (links) {
			// Not sure why this is sometimes null
			for (const link of links) {
				newDecorations.push(LinkOccurrence.decoration(link, useMetaKey));
			}
		}

		this.editor.changeDecorations((changeAccessor) => {
			const decorations = changeAccessor.deltaDecorations(oldDecorations, newDecorations);
			consoleObservableLogger.debug(`updateDecorations(links=${links}): decorations → ${decorations}`);

			this.currentOccurrences = {};
			this.activeLinkDecorationId = null;
			consoleObservableLogger.debug(`updateDecorations(links=${links}): this.currentOccurrences → ${this.currentOccurrences}`);
			for (let i = 0, len = decorations.length; i < len; i++) {
				const occurence = new LinkOccurrence(links[i], decorations[i]);
				consoleObservableLogger.debug(`updateDecorations(links=${links}): this.activeLinkDecorationId → ${this.activeLinkDecorationId}`);
				consoleObservableLogger.debug(`updateDecorations(links=${links}): occurence → ${occurence}`);
				this.currentOccurrences[occurence.decorationId] = occurence;
			}
		});
	}

	private _onEditorMouseMove(mouseEvent: ClickLinkMouseEvent, withKey: ClickLinkKeyboardEvent | null): void {
		const useMetaKey = (this.editor.getOption(EditorOption.multiCursorModifier) === 'altKey');
		consoleObservableLogger.debug(`_onEditorMouseMove(mouseEvent=${mouseEvent},withKey=${withKey}): useMetaKey → ${useMetaKey}`);
		if (this.isEnabled(mouseEvent, withKey)) {
			consoleObservableLogger.debug(`>>> Entering _onEditorMouseMove(mouseEvent=${mouseEvent},withKey=${withKey})`);
			this.cleanUpActiveLinkDecoration(); // always remove previous link decoration as their can only be one
			const occurrence = this.getLinkOccurrence(mouseEvent.target.position);
			consoleObservableLogger.debug(`_onEditorMouseMove(mouseEvent=${mouseEvent},withKey=${withKey}): occurrence → ${occurrence}`);
			if (occurrence) {
				this.editor.changeDecorations((changeAccessor) => {
					occurrence.activate(changeAccessor, useMetaKey);
					this.activeLinkDecorationId = occurrence.decorationId;
				});
			consoleObservableLogger.debug(`<<< Exiting _onEditorMouseMove(mouseEvent=${mouseEvent},withKey=${withKey})`);
			}
		} else {
			consoleObservableLogger.debug(`_onEditorMouseMove(mouseEvent=${mouseEvent},withKey=${withKey}): this.activeLinkDecorationId → ${this.activeLinkDecorationId}`);
			this.cleanUpActiveLinkDecoration();
		}
	}

	private cleanUpActiveLinkDecoration(): void {
		const useMetaKey = (this.editor.getOption(EditorOption.multiCursorModifier) === 'altKey');
		consoleObservableLogger.debug(`cleanUpActiveLinkDecoration(): useMetaKey → ${useMetaKey}`);
		consoleObservableLogger.debug('>>> Entering cleanUpActiveLinkDecoration()');
		if (this.activeLinkDecorationId) {
			const occurrence = this.currentOccurrences[this.activeLinkDecorationId];
			if (occurrence) {
				this.editor.changeDecorations((changeAccessor) => {
					occurrence.deactivate(changeAccessor, useMetaKey);
				});
			}

			this.activeLinkDecorationId = null;
			consoleObservableLogger.debug(`cleanUpActiveLinkDecoration(): this.activeLinkDecorationId → ${this.activeLinkDecorationId}`);
		}
	}

	private onEditorMouseUp(mouseEvent: ClickLinkMouseEvent): void {
		if (!this.isEnabled(mouseEvent)) {
			consoleObservableLogger.debug(`>>> Entering onEditorMouseUp(mouseEvent=${mouseEvent})`);
			return;
		}
		const occurrence = this.getLinkOccurrence(mouseEvent.target.position);
		if (!occurrence) {
			return;
		}
		this.openLinkOccurrence(occurrence, mouseEvent.hasSideBySideModifier, true /* from user gesture */);
		consoleObservableLogger.debug(`onEditorMouseUp(mouseEvent=${mouseEvent}): occurrence → ${occurrence}`);
	}

	public openLinkOccurrence(occurrence: LinkOccurrence, openToSide: boolean, fromUserGesture = false): void {

		if (!this.openerService) {
			consoleObservableLogger.debug(`>>> Entering openLinkOccurrence(occurrence=${occurrence},openToSide=${openToSide},fromUserGesture=${fromUserGesture})`);
			consoleObservableLogger.debug(`<<< Exiting openLinkOccurrence(occurrence=${occurrence},openToSide=${openToSide},fromUserGesture=${fromUserGesture})`);
			return;
		}

		const { link } = occurrence;

		link.resolve(CancellationToken.None).then(uri => {

			// Support for relative file URIs of the shape file://./relativeFile.txt or file:///./relativeFile.txt
			if (typeof uri === 'string' && this.editor.hasModel()) {
				const modelUri = this.editor.getModel().uri;
				consoleObservableLogger.debug(`openLinkOccurrence(occurrence=${occurrence},openToSide=${openToSide},fromUserGesture=${fromUserGesture}): modelUri → ${modelUri}`);
				if (modelUri.scheme === Schemas.file && uri.startsWith(`${Schemas.file}:`)) {
					const parsedUri = URI.parse(uri);
					consoleObservableLogger.debug(`openLinkOccurrence(occurrence=${occurrence},openToSide=${openToSide},fromUserGesture=${fromUserGesture}): parsedUri → ${parsedUri}`);
					if (parsedUri.scheme === Schemas.file) {
						const fsPath = resources.originalFSPath(parsedUri);
						consoleObservableLogger.debug(`openLinkOccurrence(occurrence=${occurrence},openToSide=${openToSide},fromUserGesture=${fromUserGesture}): fsPath → ${fsPath}`);

						let relativePath: string | null = null;
						if (fsPath.startsWith('/./') || fsPath.startsWith('\\.\\')) {
							relativePath = `.${fsPath.substr(1)}`;
						} else if (fsPath.startsWith('//./') || fsPath.startsWith('\\\\.\\')) {
							relativePath = `.${fsPath.substr(2)}`;
						}

						if (relativePath) {
							uri = resources.joinPath(modelUri, relativePath);
						}
					}
				}
			}

			return this.openerService.open(uri, { openToSide, fromUserGesture, allowContributedOpeners: true, allowCommands: true, fromWorkspace: true });

		}, err => {
			const messageOrError =
				err instanceof Error ? err.message : err;
			// different error cases
			if (messageOrError === 'invalid') {
				this.notificationService.warn(nls.localize('invalid.url', 'Failed to open this link because it is not well-formed: {0}', link.url!.toString()));
			} else if (messageOrError === 'missing') {
				this.notificationService.warn(nls.localize('missing.url', 'Failed to open this link because its target is missing.'));
			} else {
				onUnexpectedError(err);
			}
		});
	}

	public getLinkOccurrence(position: Position | null): LinkOccurrence | null {
		if (!this.editor.hasModel() || !position) {
			consoleObservableLogger.debug(`>>> Entering getLinkOccurrence(position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting getLinkOccurrence(position=${position})`);
			return null;
		}
		const decorations = this.editor.getModel().getDecorationsInRange({
			startLineNumber: position.lineNumber,
			startColumn: position.column,
			endLineNumber: position.lineNumber,
			endColumn: position.column
		}, 0, true);

		for (const decoration of decorations) {
			const currentOccurrence = this.currentOccurrences[decoration.id];
			consoleObservableLogger.debug(`getLinkOccurrence(position=${position}): decorations → ${decorations}`);
			if (currentOccurrence) {
				return currentOccurrence;
			}
		}

		return null;
	}

	private isEnabled(mouseEvent: ClickLinkMouseEvent, withKey?: ClickLinkKeyboardEvent | null): boolean {
		consoleObservableLogger.debug(`>>> Entering isEnabled(mouseEvent=${mouseEvent},withKey=${withKey})`);
		consoleObservableLogger.debug(`<<< Exiting isEnabled(mouseEvent=${mouseEvent},withKey=${withKey})`);
		return Boolean(
			(mouseEvent.target.type === MouseTargetType.CONTENT_TEXT)
			&& ((mouseEvent.hasTriggerModifier || (withKey && withKey.keyCodeIsTriggerKey)) || mouseEvent.isMiddleClick && mouseEvent.mouseMiddleClickAction === 'openLink')
		);
	}

	private stop(): void {
		this.computeLinks.cancel();
		if (this.activeLinksList) {
			consoleObservableLogger.debug('>>> Entering stop()');
			this.activeLinksList?.dispose();
			this.activeLinksList = null;
		}
		if (this.computePromise) {
			consoleObservableLogger.debug(`stop(): this.activeLinksList → ${this.activeLinksList}`);
			this.computePromise.cancel();
			this.computePromise = null;
			consoleObservableLogger.debug(`stop(): this.computePromise → ${this.computePromise}`);
		}
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		this.stop();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

const decoration = {
	general: ModelDecorationOptions.register({
		description: 'detected-link',
		stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
		collapseOnReplaceEdit: true,
		inlineClassName: 'detected-link'
	}),
	active: ModelDecorationOptions.register({
		description: 'detected-link-active',
		stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
		collapseOnReplaceEdit: true,
		inlineClassName: 'detected-link-active'
	})
};

class LinkOccurrence {

	public static decoration(link: Link, useMetaKey: boolean): IModelDeltaDecoration {
		consoleObservableLogger.debug(`>>> Entering decoration(link=${link},useMetaKey=${useMetaKey})`);
		return {
			range: link.range,
			options: LinkOccurrence._getOptions(link, useMetaKey, false)
		};
		consoleObservableLogger.debug(`<<< Exiting decoration(link=${link},useMetaKey=${useMetaKey})`);
	}

	private static _getOptions(link: Link, useMetaKey: boolean, isActive: boolean): ModelDecorationOptions {
		consoleObservableLogger.debug(`>>> Entering _getOptions(link=${link},useMetaKey=${useMetaKey},isActive=${isActive})`);
		const options = { ... (isActive ? decoration.active : decoration.general) };
		consoleObservableLogger.debug(`_getOptions(link=${link},useMetaKey=${useMetaKey},isActive=${isActive}): options → ${options}`);
		options.hoverMessage = getHoverMessage(link, useMetaKey);
		consoleObservableLogger.debug(`<<< Exiting _getOptions(link=${link},useMetaKey=${useMetaKey},isActive=${isActive})`);
		return options;
	}

	public decorationId: string;
	public link: Link;

	constructor(link: Link, decorationId: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(link=${link},decorationId=${decorationId})`);
		this.link = link;
		this.decorationId = decorationId;
		consoleObservableLogger.debug(`constructor(link=${link},decorationId=${decorationId}): this.decorationId → ${this.decorationId}`);
		consoleObservableLogger.debug('>>> Entering constructor()');
	}

	public activate(changeAccessor: IModelDecorationsChangeAccessor, useMetaKey: boolean): void {
		consoleObservableLogger.debug(`>>> Entering activate(changeAccessor=${changeAccessor},useMetaKey=${useMetaKey})`);
		changeAccessor.changeDecorationOptions(this.decorationId, LinkOccurrence._getOptions(this.link, useMetaKey, true));
		consoleObservableLogger.debug(`<<< Exiting activate(changeAccessor=${changeAccessor},useMetaKey=${useMetaKey})`);
	}

	public deactivate(changeAccessor: IModelDecorationsChangeAccessor, useMetaKey: boolean): void {
		consoleObservableLogger.debug(`>>> Entering deactivate(changeAccessor=${changeAccessor},useMetaKey=${useMetaKey})`);
		changeAccessor.changeDecorationOptions(this.decorationId, LinkOccurrence._getOptions(this.link, useMetaKey, false));
		consoleObservableLogger.debug(`<<< Exiting deactivate(changeAccessor=${changeAccessor},useMetaKey=${useMetaKey})`);
	}
}

function getHoverMessage(link: Link, useMetaKey: boolean): MarkdownString {
	const executeCmd = link.url && /^command:/i.test(link.url.toString());
	consoleObservableLogger.debug(`getHoverMessage(link=${link},useMetaKey=${useMetaKey}): executeCmd → ${executeCmd}`);

	const label = link.tooltip
		? link.tooltip
		: executeCmd
			? nls.localize('links.navigate.executeCmd', 'Execute command')
			: nls.localize('links.navigate.follow', 'Follow link');

	const kb = useMetaKey
		? platform.isMacintosh
			? nls.localize('links.navigate.kb.meta.mac', "cmd + click")
			: nls.localize('links.navigate.kb.meta', "ctrl + click")
		: platform.isMacintosh
			? nls.localize('links.navigate.kb.alt.mac', "option + click")
			: nls.localize('links.navigate.kb.alt', "alt + click");

	if (link.url) {
		consoleObservableLogger.debug(`>>> Entering getHoverMessage(link=${link},useMetaKey=${useMetaKey})`);
		let nativeLabel = '';
		if (/^command:/i.test(link.url.toString())) {
			consoleObservableLogger.debug(`getHoverMessage(link=${link},useMetaKey=${useMetaKey}): nativeLabel → ${nativeLabel}`);
			// Don't show complete command arguments in the native tooltip
			const match = link.url.toString().match(/^command:([^?#]+)/);
			if (match) {
				consoleObservableLogger.debug(`getHoverMessage(link=${link},useMetaKey=${useMetaKey}): match → ${match}`);
				const commandId = match[1];
				nativeLabel = nls.localize('tooltip.explanation', "Execute command {0}", commandId);
			}
		}
		const hoverMessage = new MarkdownString('', true)
			.appendLink(link.url.toString(true).replace(/ /g, '%20'), label, nativeLabel)
			.appendMarkdown(` (${kb})`);
		consoleObservableLogger.debug(`<<< Exiting getHoverMessage(link=${link},useMetaKey=${useMetaKey})`);
		return hoverMessage;
	} else {
		consoleObservableLogger.debug(`getHoverMessage(link=${link},useMetaKey=${useMetaKey}): hoverMessage → ${hoverMessage}`);
		return new MarkdownString().appendText(`${label} (${kb})`);
	}
}

class OpenLinkAction extends EditorAction {

	constructor() {
		super({
			id: 'editor.action.openLink',
			label: nls.localize2('label', "Open Link"),
			precondition: undefined
		});
	}

	public run(accessor: ServicesAccessor, editor: ICodeEditor): void {
		const linkDetector = LinkDetector.get(editor);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): linkDetector → ${linkDetector}`);
		if (!linkDetector) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},editor=${editor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},editor=${editor})`);
			return;
		}
		if (!editor.hasModel()) {
			return;
		}

		const selections = editor.getSelections();
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): selections → ${selections}`);
		for (const sel of selections) {
			const link = linkDetector.getLinkOccurrence(sel.getEndPosition());
			consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): link → ${link}`);
			if (link) {
				linkDetector.openLinkOccurrence(link, false);
			}
		}
	}
}

registerEditorContribution(LinkDetector.ID, LinkDetector, EditorContributionInstantiation.AfterFirstRender);
registerEditorAction(OpenLinkAction);
