/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ICompressedTreeElement, ICompressedTreeNode } from '../../../../base/browser/ui/tree/compressedObjectTreeModel.js';
import { ICompressibleTreeRenderer } from '../../../../base/browser/ui/tree/objectTree.js';
import { ITreeNode } from '../../../../base/browser/ui/tree/tree.js';
import { ActionRunner } from '../../../../base/common/actions.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { autorun } from '../../../../base/common/observable.js';
import { basename, dirname, extUriBiasedIgnorePathCase, isEqual, relativePath } from '../../../../base/common/resources.js';
import { IResourceNode, ResourceTree } from '../../../../base/common/resourceTree.js';
import { URI } from '../../../../base/common/uri.js';
import { MenuWorkbenchToolBar } from '../../../../platform/actions/browser/toolbar.js';
import { MenuId } from '../../../../platform/actions/common/actions.js';
import { IContextKey, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { FileKind } from '../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '../../../../platform/instantiation/common/serviceCollection.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { bindContextKey } from '../../../../platform/observable/common/platformObservableUtils.js';
import { IResourceLabel, ResourceLabels } from '../../../../workbench/browser/labels.js';
import { ChatContextKeys } from '../../../../workbench/contrib/chat/common/actions/chatContextKeys.js';
import { isIChatSessionFileChange2 } from '../../../../workbench/contrib/chat/common/chatSessionsService.js';
import { ModifiedFileEntryState } from '../../../../workbench/contrib/chat/common/editing/chatEditingService.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';
import { GITHUB_REMOTE_FILE_SCHEME, ISessionFileChange } from '../../../services/sessions/common/session.js';
import { ActiveSessionContextKeys, ChangesContextKeys, ChangesViewMode } from '../common/changes.js';
import { IChangesViewService } from '../common/changesViewService.js';

const $ = dom.$;

function getChangesFileUri(change: ISessionFileChange): URI {
	consoleObservableLogger.debug(`>>> Entering getChangesFileUri(change=${change})`);
	consoleObservableLogger.debug(`<<< Exiting getChangesFileUri(change=${change})`);
	return isIChatSessionFileChange2(change) ? change.uri : change.modifiedUri;
}

export function isChangesFileResource(change: ISessionFileChange, resource: URI): boolean {
	consoleObservableLogger.debug(`>>> Entering isChangesFileResource(change=${change},resource=${resource})`);
	consoleObservableLogger.debug(`<<< Exiting isChangesFileResource(change=${change},resource=${resource})`);
	return isEqual(change.originalUri, resource)
		|| isEqual(change.modifiedUri, resource)
		|| isEqual(getChangesFileUri(change), resource);
}

export function toIChangesFileItem(changes: readonly ISessionFileChange[]): IChangesFileItem[] {
	consoleObservableLogger.debug(`>>> Entering toIChangesFileItem(changes=${changes})`);
	return changes.map(change => {
		const isAddition = change.originalUri === undefined;
		const isDeletion = change.modifiedUri === undefined;
		const uri = getChangesFileUri(change);

		return {
			type: 'file',
			uri,
			originalUri: change.originalUri,
			isDeletion,
			state: ModifiedFileEntryState.Accepted,
			changeType: isAddition
				? 'added'
				: isDeletion
					? 'deleted'
					: 'modified',
			linesAdded: change.insertions,
			linesRemoved: change.deletions
		} satisfies IChangesFileItem;
	});
}

type ChangeType = 'added' | 'modified' | 'deleted' | 'none';

export interface IChangesFileItem {
	readonly type: 'file';
	readonly uri: URI;
	readonly originalUri?: URI;
	readonly state: ModifiedFileEntryState;
	readonly isDeletion: boolean;
	readonly changeType: ChangeType;
	readonly linesAdded: number;
	readonly linesRemoved: number;
}

export interface IChangesRootItem {
	readonly type: 'root';
	readonly uri: URI;
	readonly name: string;
}

export interface IChangesTreeRootInfo {
	readonly root: IChangesRootItem;
	readonly resourceTreeRootUri: URI;
}

export type ChangesTreeElement = IChangesRootItem | IChangesFileItem | IResourceNode<IChangesFileItem, undefined>;

export function isChangesFileItem(element: ChangesTreeElement): element is IChangesFileItem {
	consoleObservableLogger.debug(`>>> Entering isChangesFileItem(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isChangesFileItem(element=${element})`);
	return !ResourceTree.isResourceNode(element) && element.type === 'file';
}

export function isChangesRootItem(element: ChangesTreeElement): element is IChangesRootItem {
	consoleObservableLogger.debug(`>>> Entering isChangesRootItem(element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting isChangesRootItem(element=${element})`);
	return !ResourceTree.isResourceNode(element) && element.type === 'root';
}

export function buildTreeChildren(items: IChangesFileItem[], treeRootInfo?: IChangesTreeRootInfo): ICompressedTreeElement<ChangesTreeElement>[] {
	if (items.length === 0) {
		consoleObservableLogger.debug(`>>> Entering buildTreeChildren(items=${items},treeRootInfo=${treeRootInfo})`);
		consoleObservableLogger.debug(`<<< Exiting buildTreeChildren(items=${items},treeRootInfo=${treeRootInfo})`);
		return [];
	}

	let rootUri = treeRootInfo?.resourceTreeRootUri ?? URI.file('/');
	consoleObservableLogger.debug(`buildTreeChildren(items=${items},treeRootInfo=${treeRootInfo}): rootUri → ${rootUri}`);

	// For github-remote-file URIs, set the root to /{owner}/{repo}/{ref}
	// so the tree shows repo-relative paths instead of internal URI segments.
	if (!treeRootInfo && items[0].uri.scheme === GITHUB_REMOTE_FILE_SCHEME) {
		const parts = items[0].uri.path.split('/').filter(Boolean);
		consoleObservableLogger.debug(`buildTreeChildren(items=${items},treeRootInfo=${treeRootInfo}): parts → ${parts}`);
		if (parts.length >= 3) {
			rootUri = items[0].uri.with({ path: '/' + parts.slice(0, 3).join('/') });
		}
	}

	const resourceTree = new ResourceTree<IChangesFileItem, undefined>(undefined, rootUri, extUriBiasedIgnorePathCase);
	consoleObservableLogger.debug(`buildTreeChildren(items=${items},treeRootInfo=${treeRootInfo}): resourceTree → ${resourceTree}`);
	for (const item of items) {
		resourceTree.add(item.uri, item);
	}

	function convertChildren(parent: IResourceNode<IChangesFileItem, undefined>): ICompressedTreeElement<ChangesTreeElement>[] {
		const result: ICompressedTreeElement<ChangesTreeElement>[] = [];
		for (const child of parent.children) {
			consoleObservableLogger.debug(`>>> Entering convertChildren(parent=${parent})`);
			if (child.element && child.childrenCount === 0) {
				// Leaf node — just the file item
				result.push({
					element: child.element,
					collapsible: false,
					incompressible: true,
				});
			} else {
				// Folder node. Ensure that the first level of folders under
				// the root folder are not being collapsed with the root folder
				// as that is a special node showing the workspace folder and
				// branch information.
				result.push({
					element: child,
					children: convertChildren(child),
					incompressible: parent === resourceTree.root,
					collapsible: true,
					collapsed: false,
				});
			consoleObservableLogger.debug(`<<< Exiting convertChildren(parent=${parent})`);
			}
		}
		return result;
	}

	const children = convertChildren(resourceTree.root);
	if (!treeRootInfo) {
		return children;
	}

	return [{
		element: treeRootInfo.root,
		children,
		collapsible: true,
		collapsed: false,
		incompressible: true,
	}];
}

interface IChangesTreeTemplate {
	readonly label: IResourceLabel;
	readonly toolbar: MenuWorkbenchToolBar;
	readonly changeKindContextKey: IContextKey<'root' | 'folder' | 'file'>;
	readonly reviewCommentsBadge: HTMLElement;
	readonly agentFeedbackBadge: HTMLElement;
	readonly decorationBadge: HTMLElement;
	readonly addedSpan: HTMLElement;
	readonly removedSpan: HTMLElement;
	readonly lineCountsContainer: HTMLElement;
	readonly elementDisposables: DisposableStore;
	readonly templateDisposables: DisposableStore;
}

export class ChangesTreeRenderer implements ICompressibleTreeRenderer<ChangesTreeElement, void, IChangesTreeTemplate> {
	static TEMPLATE_ID = 'changesTreeRenderer';
	readonly templateId: string = ChangesTreeRenderer.TEMPLATE_ID;

	constructor(
		private labels: ResourceLabels,
		private actionRunner: ActionRunner | undefined,
		private getRootUri: () => URI | undefined,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IChangesViewService private readonly changesViewService: IChangesViewService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@ILabelService private readonly labelService: ILabelService,
		@ISessionsService private readonly sessionsService: ISessionsService,
	) { }

	renderTemplate(container: HTMLElement): IChangesTreeTemplate {
		const templateDisposables = new DisposableStore();
		consoleObservableLogger.debug(`renderTemplate(container=${container}): templateDisposables → ${templateDisposables}`);
		const label = templateDisposables.add(this.labels.create(container, { supportHighlights: true, supportIcons: true }));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): label → ${label}`);

		const reviewCommentsBadge = dom.$('.changes-review-comments-badge');
		consoleObservableLogger.debug(`renderTemplate(container=${container}): reviewCommentsBadge → ${reviewCommentsBadge}`);
		label.element.appendChild(reviewCommentsBadge);

		const agentFeedbackBadge = dom.$('.changes-agent-feedback-badge');
		consoleObservableLogger.debug(`renderTemplate(container=${container}): agentFeedbackBadge → ${agentFeedbackBadge}`);
		label.element.appendChild(agentFeedbackBadge);

		const lineCountsContainer = $('.working-set-line-counts');
		consoleObservableLogger.debug(`renderTemplate(container=${container}): lineCountsContainer → ${lineCountsContainer}`);
		const addedSpan = dom.$('.working-set-lines-added');
		consoleObservableLogger.debug(`renderTemplate(container=${container}): addedSpan → ${addedSpan}`);
		const removedSpan = dom.$('.working-set-lines-removed');
		consoleObservableLogger.debug(`renderTemplate(container=${container}): removedSpan → ${removedSpan}`);
		lineCountsContainer.appendChild(addedSpan);
		lineCountsContainer.appendChild(removedSpan);
		label.element.appendChild(lineCountsContainer);

		const actionBarContainer = $('.chat-collapsible-list-action-bar');
		consoleObservableLogger.debug(`renderTemplate(container=${container}): actionBarContainer → ${actionBarContainer}`);
		const contextKeyService = templateDisposables.add(this.contextKeyService.createScoped(actionBarContainer));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): contextKeyService → ${contextKeyService}`);
		const scopedInstantiationService = templateDisposables.add(this.instantiationService.createChild(new ServiceCollection([IContextKeyService, contextKeyService])));
		const toolbar = templateDisposables.add(scopedInstantiationService.createInstance(MenuWorkbenchToolBar, actionBarContainer, MenuId.AgentsChangeInlineToolbar, {
			menuOptions: { shouldForwardArgs: true, arg: undefined }, actionRunner: this.actionRunner
		}));
		label.element.appendChild(actionBarContainer);
		consoleObservableLogger.debug(`renderTemplate(container=${container}): scopedInstantiationService → ${scopedInstantiationService}`);
		consoleObservableLogger.debug(`renderTemplate(container=${container}): toolbar → ${toolbar}`);

		templateDisposables.add(bindContextKey(ChatContextKeys.agentSessionType, contextKeyService, reader => {
			consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
			const activeSession = this.sessionsService.activeSession.read(reader);
			consoleObservableLogger.debug(`renderTemplate(container=${container}): activeSession → ${activeSession}`);
			consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
			return activeSession?.sessionType ?? '';
		}));

		templateDisposables.add(bindContextKey(ActiveSessionContextKeys.HasGitRepository, contextKeyService, reader => {
			return this.changesViewService.activeSessionHasGitRepositoryObs.read(reader);
		}));

		templateDisposables.add(bindContextKey(ChangesContextKeys.VersionMode, contextKeyService, reader => {
			return this.changesViewService.activeSessionChangesetObs.read(reader)?.id ?? '';
		}));

		const changeKindContextKey = ChangesContextKeys.ChangeKind.bindTo(contextKeyService);
		consoleObservableLogger.debug(`renderTemplate(container=${container}): changeKindContextKey → ${changeKindContextKey}`);

		const decorationBadge = dom.$('.changes-decoration-badge');
		consoleObservableLogger.debug(`renderTemplate(container=${container}): decorationBadge → ${decorationBadge}`);
		label.element.appendChild(decorationBadge);

		return { label, toolbar, changeKindContextKey, reviewCommentsBadge, agentFeedbackBadge, decorationBadge, addedSpan, removedSpan, lineCountsContainer, elementDisposables: new DisposableStore(), templateDisposables };
	}

	renderElement(node: ITreeNode<ChangesTreeElement, void>, _index: number, templateData: IChangesTreeTemplate): void {
		const element = node.element;
		templateData.label.element.style.display = 'flex';

		if (isChangesRootItem(element)) {
			consoleObservableLogger.debug(`>>> Entering renderElement(node=${node},_index=${_index},templateData=${templateData})`);
			// Root element
			consoleObservableLogger.debug(`<<< Exiting renderElement(node=${node},_index=${_index},templateData=${templateData})`);
			this.renderRootElement(element, templateData);
		} else if (ResourceTree.isResourceNode(element)) {
			// Folder element
			this.renderFolderElement(element, templateData);
		} else {
			// File element
			this.renderFileElement(element, templateData);
		}
	}

	renderCompressedElements(node: ITreeNode<ICompressedTreeNode<ChangesTreeElement>, void>, _index: number, templateData: IChangesTreeTemplate): void {
		const compressed = node.element as ICompressedTreeNode<IResourceNode<IChangesFileItem, undefined>>;
		const folder = compressed.elements[compressed.elements.length - 1];

		templateData.label.element.style.display = 'flex';

		const label = compressed.elements.map(e => e.name);
		templateData.label.setResource({ resource: folder.uri, name: label }, {
			fileKind: FileKind.FOLDER,
			separator: this.labelService.getSeparator(folder.uri.scheme),
		});

		consoleObservableLogger.debug(`renderCompressedElements(node=${node},_index=${_index},templateData=${templateData}): label → ${label}`);
		// Hide file-specific decorations for folders
		templateData.reviewCommentsBadge.style.display = 'none';
		templateData.agentFeedbackBadge.style.display = 'none';
		templateData.decorationBadge.style.display = 'none';
		templateData.lineCountsContainer.style.display = 'none';

		if (templateData.toolbar) {
			consoleObservableLogger.debug(`>>> Entering renderCompressedElements(node=${node},_index=${_index},templateData=${templateData})`);
			consoleObservableLogger.debug(`<<< Exiting renderCompressedElements(node=${node},_index=${_index},templateData=${templateData})`);
			templateData.toolbar.context = folder;
		}

		templateData.changeKindContextKey.set('folder');
	}

	private renderFileElement(data: IChangesFileItem, templateData: IChangesTreeTemplate): void {
		const root = this.getRootUri();
		consoleObservableLogger.warn(`renderFileElement(data=${data},templateData=${templateData}): root → ${root}`);
		const viewMode = this.changesViewService.viewModeObs.get();

		templateData.label.setResource({
			resource: data.uri,
			name: basename(data.uri),
			description: viewMode === ChangesViewMode.List
				? root
					? relativePath(root, dirname(data.uri))
					: undefined
				: undefined,
		}, {
			fileKind: FileKind.FILE,
			fileDecorations: undefined,
			strikethrough: data.changeType === 'deleted'
		});

		const showChangeDecorations = data.changeType !== 'none';

		// Show file-specific decorations for changed files only
		templateData.lineCountsContainer.style.display = showChangeDecorations ? '' : 'none';
		templateData.decorationBadge.style.display = showChangeDecorations ? '' : 'none';

		// Review comments
		templateData.elementDisposables.add(autorun(reader => {
			consoleObservableLogger.debug(`>>> Entering renderFileElement(data=${data},templateData=${templateData})`);
			const reviewCommentByFile = this.changesViewService.activeSessionReviewCommentCountByFileObs.read(reader);
			const reviewCommentCount = reviewCommentByFile?.get(data.uri.fsPath) ?? 0;
			consoleObservableLogger.debug(`renderFileElement(data=${data},templateData=${templateData}): reviewCommentByFile → ${reviewCommentByFile}`);
			consoleObservableLogger.debug(`renderFileElement(data=${data},templateData=${templateData}): reviewCommentCount → ${reviewCommentCount}`);

			if (reviewCommentCount > 0) {
				templateData.reviewCommentsBadge.style.display = '';
				templateData.reviewCommentsBadge.className = 'changes-review-comments-badge';
				templateData.reviewCommentsBadge.replaceChildren(
					dom.$('.codicon.codicon-comment-unresolved'),
					dom.$('span', undefined, `${reviewCommentCount}`)
				);
			} else {
				templateData.reviewCommentsBadge.style.display = 'none';
				templateData.reviewCommentsBadge.replaceChildren();
			consoleObservableLogger.debug(`<<< Exiting renderFileElement(data=${data},templateData=${templateData})`);
			}
		}));

		// Agent feedback
		templateData.elementDisposables.add(autorun(reader => {
			const agentFeedbackByFile = this.changesViewService.activeSessionAgentFeedbackCountByFileObs.read(reader);
			consoleObservableLogger.debug(`renderFileElement(data=${data},templateData=${templateData}): agentFeedbackByFile → ${agentFeedbackByFile}`);
			const agentFeedbackCount = agentFeedbackByFile?.get(data.uri.fsPath) ?? 0;
			consoleObservableLogger.debug(`renderFileElement(data=${data},templateData=${templateData}): agentFeedbackCount → ${agentFeedbackCount}`);

			if (agentFeedbackCount > 0) {
				templateData.agentFeedbackBadge.style.display = '';
				templateData.agentFeedbackBadge.className = 'changes-agent-feedback-badge';
				templateData.agentFeedbackBadge.replaceChildren(
					dom.$('.codicon.codicon-comment'),
					dom.$('span', undefined, `${agentFeedbackCount}`)
				);
			} else {
				templateData.agentFeedbackBadge.style.display = 'none';
				templateData.agentFeedbackBadge.replaceChildren();
			}
		}));

		const badge = templateData.decorationBadge;
		badge.className = 'changes-decoration-badge';
		consoleObservableLogger.debug(`renderFileElement(data=${data},templateData=${templateData}): badge.className → ${badge.className}`);
		if (showChangeDecorations) {
			// Update decoration badge (A/M/D)
			switch (data.changeType) {
				case 'added':
					badge.textContent = 'A';
					consoleObservableLogger.debug(`renderFileElement(data=${data},templateData=${templateData}): badge.textContent → ${badge.textContent}`);
					badge.classList.add('added');
					break;
				case 'deleted':
					badge.textContent = 'D';
					badge.classList.add('deleted');
					break;
				case 'modified':
				default:
					badge.textContent = 'M';
					badge.classList.add('modified');
					break;
			}

			templateData.addedSpan.textContent = `+${data.linesAdded}`;
			templateData.removedSpan.textContent = `-${data.linesRemoved}`;

			// eslint-disable-next-line no-restricted-syntax
			templateData.label.element.querySelector('.monaco-icon-name-container')?.classList.add('modified');
		} else {
			badge.textContent = '';
			// eslint-disable-next-line no-restricted-syntax
			templateData.label.element.querySelector('.monaco-icon-name-container')?.classList.remove('modified');
		}

		templateData.toolbar.context = data;
		templateData.changeKindContextKey.set('file');
	}

	private renderRootElement(data: IChangesRootItem, templateData: IChangesTreeTemplate): void {
		consoleObservableLogger.debug(`>>> Entering renderRootElement(data=${data},templateData=${templateData})`);
		templateData.label.setResource({
			resource: data.uri,
			name: data.name,
		}, {
			fileKind: FileKind.ROOT_FOLDER,
			separator: this.labelService.getSeparator(data.uri.scheme, data.uri.authority),
		});

		templateData.reviewCommentsBadge.style.display = 'none';
		templateData.agentFeedbackBadge.style.display = 'none';
		templateData.decorationBadge.style.display = 'none';
		templateData.lineCountsContainer.style.display = 'none';

		templateData.toolbar.context = data.uri;
		templateData.changeKindContextKey.set('root');
		consoleObservableLogger.debug(`<<< Exiting renderRootElement(data=${data},templateData=${templateData})`);
	}

	private renderFolderElement(node: IResourceNode<IChangesFileItem, undefined>, templateData: IChangesTreeTemplate): void {
		consoleObservableLogger.debug(`>>> Entering renderFolderElement(node=${node},templateData=${templateData})`);
		templateData.label.setFile(node.uri, {
			fileKind: FileKind.FOLDER,
			hidePath: true,
		});

		// Hide file-specific decorations for folders
		templateData.reviewCommentsBadge.style.display = 'none';
		templateData.agentFeedbackBadge.style.display = 'none';
		templateData.decorationBadge.style.display = 'none';
		templateData.lineCountsContainer.style.display = 'none';

		templateData.toolbar.context = node;
		templateData.changeKindContextKey.set('folder');
		consoleObservableLogger.debug(`<<< Exiting renderFolderElement(node=${node},templateData=${templateData})`);
	}

	disposeElement(_element: ITreeNode<ChangesTreeElement, void>, _index: number, templateData: IChangesTreeTemplate): void {
		consoleObservableLogger.debug(`>>> Entering disposeElement(_element=${_element},_index=${_index},templateData=${templateData})`);
		templateData.elementDisposables.clear();
		consoleObservableLogger.debug(`<<< Exiting disposeElement(_element=${_element},_index=${_index},templateData=${templateData})`);
	}

	disposeCompressedElements(_element: ITreeNode<ICompressedTreeNode<ChangesTreeElement>, void>, _index: number, templateData: IChangesTreeTemplate): void {
		consoleObservableLogger.debug(`>>> Entering disposeCompressedElements(_element=${_element},_index=${_index},templateData=${templateData})`);
		templateData.elementDisposables.clear();
		consoleObservableLogger.debug(`<<< Exiting disposeCompressedElements(_element=${_element},_index=${_index},templateData=${templateData})`);
	}

	disposeTemplate(templateData: IChangesTreeTemplate): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		templateData.elementDisposables.dispose();
		templateData.templateDisposables.dispose();
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}
}
