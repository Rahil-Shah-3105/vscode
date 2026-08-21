/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { $ } from '../../../../../../base/browser/dom.js';
import { IAction, toAction } from '../../../../../../base/common/actions.js';
import { Codicon } from '../../../../../../base/common/codicons.js';
import { combinedDisposable, Disposable, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { autorun, constObservable, derived, derivedOpts, IObservable } from '../../../../../../base/common/observable.js';
import { basename, getComparisonKey, isEqual } from '../../../../../../base/common/resources.js';
import { ThemeIcon } from '../../../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../../../nls.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { FileKind } from '../../../../../../platform/files/common/files.js';
import { IHoverService } from '../../../../../../platform/hover/browser/hover.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { ILabelService } from '../../../../../../platform/label/common/label.js';
import { IOpenerService } from '../../../../../../platform/opener/common/opener.js';
import { IThemeService } from '../../../../../../platform/theme/common/themeService.js';
import { DEFAULT_LABELS_CONTAINER, ResourceLabels } from '../../../../../browser/labels.js';
import { IEditorService } from '../../../../../services/editor/common/editorService.js';
import { createFileIconThemableTreeContainerScope } from '../../../../files/browser/views/explorerView.js';
import { IEditSessionEntryDiff } from '../../../common/editing/chatEditingService.js';
import { IChatRendererContent, IChatTurnPillsPart } from '../../../common/model/chatViewModel.js';
import { ChatTreeItem } from '../../chat.js';
import { IChatResponseFileChangesService, IChatResponseFileEdit } from '../../chatResponseFileChangesService.js';
import { diffStatsEqual, EMPTY_DIFF_STATS, IDiffStats, IPreviewFile, observeTurnStatusPillsEnabled, openChatTurnFile, previewFilesEqual, previewKind } from '../chatTurnPills.js';
import { renderChangesSummaryFileList } from './chatChangesSummaryPart.js';
import { ChatCollapsibleContentPart } from './chatCollapsibleContentPart.js';
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';

/**
 * Renders a single agent turn's changes as a checkpoint-style summary: a
 * `N files changed +ins -del` header with a "View All File Changes" action, an
 * optional inline resource-label action for the first previewable file the turn
 * produced outside the workspace, and a disclosure that expands to the list of
 * changed files. Preview candidates prefer the turn's file-edit stream.
 */
export class ChatTurnPillsContentPart extends Disposable implements IChatContentPart {

	readonly domNode: HTMLElement;

	private readonly _diffs: IObservable<readonly IEditSessionEntryDiff[]>;

	constructor(
		private readonly _content: IChatTurnPillsPart,
		_context: IChatContentPartRenderContext,
		@IChatResponseFileChangesService private readonly _chatResponseFileChangesService: IChatResponseFileChangesService,
		@IOpenerService private readonly _openerService: IOpenerService,
		@IHoverService private readonly _hoverService: IHoverService,
		@IEditorService private readonly _editorService: IEditorService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IThemeService themeService: IThemeService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@ILabelService private readonly _labelService: ILabelService,
	) {
		super();

		this.domNode = $('.chat-turn-pills-part');

		this._diffs = this._chatResponseFileChangesService.getChangesForRequest(_content.sessionResource, _content.requestId) ?? constObservable([]);

		const stats = derivedOpts<IDiffStats>({ owner: this, equalsFn: diffStatsEqual }, reader => {
			const diffs = this._diffs.read(reader);
			if (diffs.length === 0) {
				consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): diffs → ${diffs}`);
				return EMPTY_DIFF_STATS;
			}
			let insertions = 0, deletions = 0;
			for (const diff of diffs) {
				insertions += diff.added;
				deletions += diff.removed;
			}
			return { files: diffs.length, insertions, deletions };
		});

		const previewDiffs = this._chatResponseFileChangesService.getFileEditsForRequest?.(_content.sessionResource, _content.requestId) ?? constObservable([]);
		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): previewDiffs → ${previewDiffs}`);
		const previewFiles = derivedOpts<readonly IPreviewFile[]>({ owner: this, equalsFn: previewFilesEqual }, reader => {
			const created: IPreviewFile[] = [];
			const edited: IPreviewFile[] = [];
			const seen = new Set<string>();
			const addDiffs = (diffs: readonly IChatResponseFileEdit[]) => {
				consoleObservableLogger.debug(`>>> Entering addDiffs(diffs=${diffs})`);
				for (const diff of diffs) {
					consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): seen → ${seen}`);
					if (!diff.isOutsideWorkspace) {
						continue;
					}
					const kind = previewKind(diff.modifiedURI);
					consoleObservableLogger.debug(`addDiffs(diffs=${diffs}): kind → ${kind}`);
					if (!kind) {
						continue;
					}
					const key = getComparisonKey(diff.modifiedURI);
					consoleObservableLogger.warn(`addDiffs(diffs=${diffs}): key → ${key}`);
					if (seen.has(key)) {
						continue;
					}
					seen.add(key);
					// The agent host provider maps a created file's `originalURI` to its
					// `modifiedURI` (there is no before-content), so equal URIs mark a
					// creation. Created files are listed first so the primary preview is
					// the first created file, else the first edited one.
					const isCreated = isEqual(diff.originalURI, diff.modifiedURI);
					(isCreated ? created : edited).push({ uri: diff.modifiedURI, kind, created: isCreated });
					consoleObservableLogger.debug(`addDiffs(diffs=${diffs}): isCreated → ${isCreated}`);
				}
			};
			addDiffs(previewDiffs.read(reader));
			return [...created, ...edited];
		});

		const turnStatusPillsEnabled = observeTurnStatusPillsEnabled(this._configurationService);
		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): turnStatusPillsEnabled → ${turnStatusPillsEnabled}`);
		const changesEnabled = derived(this, reader => turnStatusPillsEnabled.read(reader));
		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): changesEnabled → ${changesEnabled}`);
		const previewEnabled = derived(this, reader => turnStatusPillsEnabled.read(reader));
		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): previewEnabled → ${previewEnabled}`);
		const showChanges = derived(this, reader => changesEnabled.read(reader) && stats.read(reader).files > 0);
		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): showChanges → ${showChanges}`);
		const showPreview = derived(this, reader => previewEnabled.read(reader) && previewFiles.read(reader).length > 0);
		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): showPreview → ${showPreview}`);

		// Reuse the checkpoint summary's structure and classes so the two look
		// identical. `show-file-icons` (added by the themable tree scope below)
		// lets the preview action's resource label render the file's themed icon.
		const root = this.domNode.appendChild($('.checkpoint-file-changes-summary.checkpoint-file-changes-compact'));
		consoleObservableLogger.warn(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): root → ${root}`);
		this._register(createFileIconThemableTreeContainerScope(root, themeService));

		const details = root.appendChild(document.createElement('details'));
		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): details → ${details}`);
		details.classList.add('checkpoint-file-changes-disclosure');
		const header = details.appendChild(document.createElement('summary'));
		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): header → ${header}`);
		header.classList.add('checkpoint-file-changes-summary-header');

		const resourceLabels = this._register(this._instantiationService.createInstance(ResourceLabels, DEFAULT_LABELS_CONTAINER));
		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): resourceLabels → ${resourceLabels}`);

		this._register(this._renderChangesHeader(header, stats, showChanges));
		this._register(this._renderPreviewAction(header, previewFiles, showPreview, resourceLabels));
		this._register(this._renderChevron(header, details, showChanges));
		this._register(dom.addDisposableListener(header, 'click', () => {
			root.dispatchEvent(new CustomEvent(ChatCollapsibleContentPart.userToggleEvent, { bubbles: true }));
		}));

		// Only feed diffs into the list when the changes summary is shown, so the
		// disclosure stays empty when just the preview action is enabled.
		const listDiffs = derived(this, reader => showChanges.read(reader) ? this._diffs.read(reader) : []);
		this._register(renderChangesSummaryFileList(details, listDiffs, this._instantiationService, this._editorService, this._configurationService, {
			getRowActions: diff => this._getRowActions(diff),
		}));

		consoleObservableLogger.debug(`constructor(_content=${_content},_context=${_context},_chatResponseFileChangesService=${_chatResponseFileChangesService},_openerService=${_openerService},_hoverService=${_hoverService},_editorService=${_editorService},_configurationService=${_configurationService},themeService=${themeService},_instantiationService=${_instantiationService},_labelService=${_labelService}): listDiffs → ${listDiffs}`);
		this._register(autorun(reader => {
			this.domNode.style.display = (showChanges.read(reader) || showPreview.read(reader)) ? '' : 'none';
		}));
	}

	private _renderChangesHeader(header: HTMLElement, stats: IObservable<IDiffStats>, showChanges: IObservable<boolean>): IDisposable {
		const filesLabel = header.appendChild($('span.chat-file-changes-label'));
		consoleObservableLogger.debug(`_renderChangesHeader(header=${header},stats=${stats},showChanges=${showChanges}): filesLabel → ${filesLabel}`);
		const counts = header.appendChild(document.createElement('button'));
		consoleObservableLogger.debug(`_renderChangesHeader(header=${header},stats=${stats},showChanges=${showChanges}): counts → ${counts}`);
		counts.classList.add('chat-file-changes-counts');
		counts.type = 'button';
		consoleObservableLogger.debug(`_renderChangesHeader(header=${header},stats=${stats},showChanges=${showChanges}): counts.type → ${counts.type}`);
		const addedLabel = counts.appendChild($('span.insertions'));
		consoleObservableLogger.debug(`_renderChangesHeader(header=${header},stats=${stats},showChanges=${showChanges}): addedLabel → ${addedLabel}`);
		const removedLabel = counts.appendChild($('span.deletions'));

		const hoverDisposable = this._hoverService.setupDelayedHover(counts, () => ({
			content: localize2('chat.viewTurnFileChangesSummary', 'View All File Changes')
		}));
		const clickDisposable = dom.addDisposableListener(counts, 'click', (e) => {
			consoleObservableLogger.debug(`>>> Entering _renderChangesHeader(header=${header},stats=${stats},showChanges=${showChanges})`);
			this._openChanges();
			dom.EventHelper.stop(e, true);
		});

		return combinedDisposable(hoverDisposable, clickDisposable, autorun(reader => {
			const { files, insertions, deletions } = stats.read(reader);
			const fileCountLabel = files === 1
				? localize('chat.turnChanges.oneFile', '1 file changed')
				: localize('chat.turnChanges.manyFiles', '{0} files changed', files);
			filesLabel.textContent = fileCountLabel;
			addedLabel.textContent = `+${insertions}`;
			removedLabel.textContent = `-${deletions}`;
			counts.setAttribute('aria-label', localize(
				'chat.turnChanges.viewAllAccessible',
				'View all file changes, {0} lines added, {1} lines deleted',
				insertions,
				deletions
			));
			header.setAttribute('aria-label', localize(
				'chat.turnChanges.accessibleSummary',
				'{0}, {1} lines added, {2} lines deleted',
				fileCountLabel,
				insertions,
				deletions
			));

			const show = showChanges.read(reader);
			filesLabel.classList.toggle('hidden', !show);
			counts.classList.toggle('hidden', !show);
		}));
	}

	private _renderPreviewAction(header: HTMLElement, previewFiles: IObservable<readonly IPreviewFile[]>, showPreview: IObservable<boolean>, resourceLabels: ResourceLabels): IDisposable {
		const container = header.appendChild($('.chat-turn-preview'));
		consoleObservableLogger.debug(`_renderPreviewAction(header=${header},previewFiles=${previewFiles},showPreview=${showPreview},resourceLabels=${resourceLabels}): container → ${container}`);
		container.appendChild($('span.chat-turn-preview-separator', { 'aria-hidden': 'true' }));

		const button = container.appendChild(document.createElement('button'));
		consoleObservableLogger.debug(`_renderPreviewAction(header=${header},previewFiles=${previewFiles},showPreview=${showPreview},resourceLabels=${resourceLabels}): button → ${button}`);
		button.classList.add('chat-turn-preview-action');
		button.type = 'button';
		consoleObservableLogger.debug(`_renderPreviewAction(header=${header},previewFiles=${previewFiles},showPreview=${showPreview},resourceLabels=${resourceLabels}): button.type → ${button.type}`);
		const label = this._register(resourceLabels.create(button, { hoverTargetOverride: button }));
		consoleObservableLogger.debug(`_renderPreviewAction(header=${header},previewFiles=${previewFiles},showPreview=${showPreview},resourceLabels=${resourceLabels}): label → ${label}`);

		const clickDisposable = dom.addDisposableListener(button, 'click', (e) => {
			consoleObservableLogger.debug(`>>> Entering _renderPreviewAction(header=${header},previewFiles=${previewFiles},showPreview=${showPreview},resourceLabels=${resourceLabels})`);
			this._openPrimaryPreview(previewFiles.get());
			dom.EventHelper.stop(e, true);
		});

		return combinedDisposable(clickDisposable, autorun(reader => {
			const files = previewFiles.read(reader);
			const primaryFile = files.at(0);
			if (primaryFile) {
				consoleObservableLogger.debug(`_renderPreviewAction(header=${header},previewFiles=${previewFiles},showPreview=${showPreview},resourceLabels=${resourceLabels}): files → ${files}`);
				const name = basename(primaryFile.uri);
				label.setResource(
					{ resource: primaryFile.uri, name },
					{
						fileKind: FileKind.FILE,
						title: localize('chat.turnPreview.tooltip', "{0} • Open File", this._labelService.getUriLabel(primaryFile.uri)),
					},
				);
				button.setAttribute('aria-label', localize('chat.turnPreview.ariaLabel', "Open File: {0}", name));
				consoleObservableLogger.debug(`_renderPreviewAction(header=${header},previewFiles=${previewFiles},showPreview=${showPreview},resourceLabels=${resourceLabels}): name → ${name}`);
			}
			container.classList.toggle('hidden', !showPreview.read(reader));
		}));
	}

	private _renderChevron(header: HTMLElement, details: HTMLDetailsElement, showChanges: IObservable<boolean>): IDisposable {
		const chevron = header.appendChild($('span.chat-file-changes-chevron.chat-collapsible-hover-chevron', { 'aria-hidden': 'true' }));
		consoleObservableLogger.debug(`_renderChevron(header=${header},details=${details},showChanges=${showChanges}): chevron → ${chevron}`);
		chevron.classList.add(...ThemeIcon.asClassNameArray(Codicon.chevronRight));

		const setExpansionState = () => {
			consoleObservableLogger.debug(`>>> Entering _renderChevron(header=${header},details=${details},showChanges=${showChanges})`);
			header.setAttribute('aria-expanded', String(details.open));
			consoleObservableLogger.debug('>>> Entering setExpansionState()');
			chevron.classList.toggle('expanded', details.open);
			consoleObservableLogger.debug(`<<< Exiting _renderChevron(header=${header},details=${details},showChanges=${showChanges})`);
			consoleObservableLogger.debug('<<< Exiting setExpansionState()');
		};
		setExpansionState();

		return combinedDisposable(
			dom.addDisposableListener(details, 'toggle', setExpansionState),
			autorun(reader => {
				chevron.classList.toggle('hidden', !showChanges.read(reader));
			}),
		);
	}

	private _openChanges(): void {
		consoleObservableLogger.debug('>>> Entering _openChanges()');
		this._chatResponseFileChangesService.openChangesForRequest(
			this._content.sessionResource,
			this._content.requestId,
			{ isLastTurn: this._content.isLastTurn },
		);
		consoleObservableLogger.debug('<<< Exiting _openChanges()');
	}

	private _openPrimaryPreview(files: readonly IPreviewFile[]): void {
		const primaryFile = files.at(0);
		consoleObservableLogger.debug(`_openPrimaryPreview(files=${files}): primaryFile → ${primaryFile}`);
		if (primaryFile) {
			consoleObservableLogger.debug(`>>> Entering _openPrimaryPreview(files=${files})`);
			openChatTurnFile(primaryFile, this._openerService, this._configurationService);
			consoleObservableLogger.debug(`<<< Exiting _openPrimaryPreview(files=${files})`);
		}
	}

	/**
	 * Row actions for the changed-files list: previewable files get a labelless,
	 * icon-free action that opens the file.
	 */
	private _getRowActions(diff: IEditSessionEntryDiff): IAction[] {
		const kind = previewKind(diff.modifiedURI);
		consoleObservableLogger.debug(`_getRowActions(diff=${diff}): kind → ${kind}`);
		if (!kind) {
			consoleObservableLogger.debug(`>>> Entering _getRowActions(diff=${diff})`);
			consoleObservableLogger.debug(`<<< Exiting _getRowActions(diff=${diff})`);
			return [];
		}
		const file: IPreviewFile = { uri: diff.modifiedURI, kind, created: isEqual(diff.originalURI, diff.modifiedURI) };
		return [toAction({
			id: 'chat.turnChanges.previewFile',
			label: localize('chat.turnChanges.preview', "Preview"),
			run: () => openChatTurnFile(file, this._openerService, this._configurationService),
		})];
	}

	hasSameContent(other: IChatRendererContent, _followingContent: IChatRendererContent[], _element: ChatTreeItem): boolean {
		consoleObservableLogger.debug(`>>> Entering hasSameContent(other=${other},_followingContent=${_followingContent},_element=${_element})`);
		consoleObservableLogger.debug(`<<< Exiting hasSameContent(other=${other},_followingContent=${_followingContent},_element=${_element})`);
		return other.kind === 'turnPills'
			&& other.requestId === this._content.requestId
			&& isEqual(other.sessionResource, this._content.sessionResource)
			&& other.isLastTurn === this._content.isLastTurn;
	}
}
