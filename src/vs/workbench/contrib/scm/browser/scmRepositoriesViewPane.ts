/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/scm.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize } from '../../../../nls.js';
import { ViewPane, IViewPaneOptions } from '../../../browser/parts/views/viewPane.js';
import { append, $ } from '../../../../base/browser/dom.js';
import { IListVirtualDelegate, IIdentityProvider } from '../../../../base/browser/ui/list/list.js';
import { IAsyncDataSource, ITreeEvent, ITreeContextMenuEvent, ITreeNode, ITreeElementRenderDetails } from '../../../../base/browser/ui/tree/tree.js';
import { IOpenEvent, WorkbenchCompressibleAsyncDataTree } from '../../../../platform/list/browser/listService.js';
import { ISCMRepository, ISCMService, ISCMViewService } from '../common/scm.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { combinedDisposable, Disposable, DisposableMap, DisposableStore, IDisposable } from '../../../../base/common/lifecycle.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IViewDescriptorService } from '../../../common/views.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { RepositoryActionRunner, RepositoryRenderer } from './scmRepositoryRenderer.js';
import { collectContextMenuActions, connectPrimaryMenu, getActionViewItemProvider, isSCMArtifactGroupTreeElement, isSCMArtifactNode, isSCMArtifactTreeElement, isSCMRepository } from './util.js';
import { Orientation } from '../../../../base/browser/ui/sash/sash.js';
import { Iterable } from '../../../../base/common/iterator.js';
import { IMenuService, MenuId } from '../../../../platform/actions/common/actions.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { observableConfigValue } from '../../../../platform/observable/common/platformObservableUtils.js';
import { autorun, IObservable, observableSignalFromEvent, runOnChange } from '../../../../base/common/observable.js';
import { Sequencer, Throttler } from '../../../../base/common/async.js';
import { SCMArtifactGroupTreeElement, SCMArtifactTreeElement } from '../common/artifact.js';
import { FuzzyScore } from '../../../../base/common/fuzzyScorer.js';
import { IconLabel } from '../../../../base/browser/ui/iconLabel/iconLabel.js';
import { SCMViewService } from './scmViewService.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { WorkbenchToolBar } from '../../../../platform/actions/browser/toolbar.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IResourceNode, ResourceTree } from '../../../../base/common/resourceTree.js';
import { URI } from '../../../../base/common/uri.js';
import { basename } from '../../../../base/common/resources.js';
import { ICompressibleTreeRenderer } from '../../../../base/browser/ui/tree/objectTree.js';
import { ICompressedTreeNode } from '../../../../base/browser/ui/tree/compressedObjectTreeModel.js';
import { IAsyncDataTreeViewState, ITreeCompressionDelegate } from '../../../../base/browser/ui/tree/asyncDataTree.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IActionViewItemProvider } from '../../../../base/browser/ui/actionbar/actionbar.js';
import { fromNow } from '../../../../base/common/date.js';

type TreeElement = ISCMRepository | SCMArtifactGroupTreeElement | SCMArtifactTreeElement | IResourceNode<SCMArtifactTreeElement, SCMArtifactGroupTreeElement>;

class ListDelegate implements IListVirtualDelegate<ISCMRepository> {

	getHeight(): number {
		consoleObservableLogger.debug('>>> Entering getHeight()');
		consoleObservableLogger.debug('<<< Exiting getHeight()');
		return 22;
	}

	getTemplateId(element: TreeElement): string {
		if (isSCMRepository(element)) {
			consoleObservableLogger.debug(`>>> Entering getTemplateId(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting getTemplateId(element=${element})`);
			return RepositoryRenderer.TEMPLATE_ID;
		} else if (isSCMArtifactGroupTreeElement(element)) {
			return ArtifactGroupRenderer.TEMPLATE_ID;
		} else if (isSCMArtifactTreeElement(element) || isSCMArtifactNode(element)) {
			return ArtifactRenderer.TEMPLATE_ID;
		} else {
			throw new Error('Invalid tree element');
		}
	}
}

interface ArtifactGroupTemplate {
	readonly icon: HTMLElement;
	readonly label: IconLabel;
	readonly actionBar: WorkbenchToolBar;
	readonly elementDisposables: DisposableStore;
	readonly templateDisposable: IDisposable;
}

class ArtifactGroupRenderer implements ICompressibleTreeRenderer<SCMArtifactGroupTreeElement, FuzzyScore, ArtifactGroupTemplate> {

	static readonly TEMPLATE_ID = 'artifactGroup';
	get templateId(): string { return ArtifactGroupRenderer.TEMPLATE_ID; }

	constructor(
		private readonly actionViewItemProvider: IActionViewItemProvider,
		@IContextMenuService private readonly _contextMenuService: IContextMenuService,
		@IContextKeyService private readonly _contextKeyService: IContextKeyService,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
		@IMenuService private readonly _menuService: IMenuService,
		@ICommandService private readonly _commandService: ICommandService,
		@ISCMViewService private readonly _scmViewService: ISCMViewService,
		@ITelemetryService private readonly _telemetryService: ITelemetryService
	) { }

	renderTemplate(container: HTMLElement): ArtifactGroupTemplate {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		const element = append(container, $('.scm-artifact-group'));
		const icon = append(element, $('.icon'));
		const label = new IconLabel(element, { supportIcons: false });

		const actionsContainer = append(element, $('.actions'));
		const actionBar = new WorkbenchToolBar(actionsContainer, { actionViewItemProvider: this.actionViewItemProvider }, this._menuService, this._contextKeyService, this._contextMenuService, this._keybindingService, this._commandService, this._telemetryService);

		consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
		return { icon, label, actionBar, elementDisposables: new DisposableStore(), templateDisposable: combinedDisposable(label, actionBar) };
	}

	renderElement(node: ITreeNode<SCMArtifactGroupTreeElement, FuzzyScore>, index: number, templateData: ArtifactGroupTemplate): void {
		const provider = node.element.repository.provider;
		const artifactGroup = node.element.artifactGroup;

		templateData.icon.className = ThemeIcon.isThemeIcon(artifactGroup.icon)
			? `icon ${ThemeIcon.asClassName(artifactGroup.icon)}`
			: '';
		templateData.label.setLabel(artifactGroup.name);

		const repositoryMenus = this._scmViewService.menus.getRepositoryMenus(provider);
		consoleObservableLogger.debug(`renderElement(node=${node},index=${index},templateData=${templateData}): repositoryMenus → ${repositoryMenus}`);
		templateData.elementDisposables.add(connectPrimaryMenu(repositoryMenus.getArtifactGroupMenu(artifactGroup), primary => {
			consoleObservableLogger.debug(`>>> Entering renderElement(node=${node},index=${index},templateData=${templateData})`);
			templateData.actionBar.setActions(primary);
		}, 'inline', provider));
		templateData.actionBar.context = artifactGroup;
		consoleObservableLogger.debug(`<<< Exiting renderElement(node=${node},index=${index},templateData=${templateData})`);
		consoleObservableLogger.debug(`>>> Entering renderElement(nodeOrElement=${nodeOrElement},index=${index},templateData=${templateData})`);
		consoleObservableLogger.debug(`<<< Exiting renderElement(nodeOrElement=${nodeOrElement},index=${index},templateData=${templateData})`);
	}

	renderCompressedElements(node: ITreeNode<ICompressedTreeNode<SCMArtifactGroupTreeElement>, FuzzyScore>, index: number, templateData: ArtifactGroupTemplate, details?: ITreeElementRenderDetails): void {
		consoleObservableLogger.debug(`>>> Entering renderCompressedElements(node=${node},index=${index},templateData=${templateData},details=${details})`);
		consoleObservableLogger.debug(`<<< Exiting renderCompressedElements(node=${node},index=${index},templateData=${templateData},details=${details})`);
		throw new Error('Should never happen since node is incompressible');
	}

	disposeElement(element: ITreeNode<SCMArtifactGroupTreeElement, FuzzyScore>, index: number, templateData: ArtifactGroupTemplate, details?: ITreeElementRenderDetails): void {
		consoleObservableLogger.debug(`>>> Entering disposeElement(element=${element},index=${index},templateData=${templateData},details=${details})`);
		templateData.elementDisposables.clear();
		consoleObservableLogger.debug(`<<< Exiting disposeElement(element=${element},index=${index},templateData=${templateData},details=${details})`);
	}

	disposeTemplate(templateData: ArtifactGroupTemplate): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		templateData.elementDisposables.dispose();
		templateData.templateDisposable.dispose();
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}
}

interface ArtifactTemplate {
	readonly icon: HTMLElement;
	readonly label: IconLabel;
	readonly timestampContainer: HTMLElement;
	readonly timestamp: HTMLElement;
	readonly actionBar: WorkbenchToolBar;
	readonly elementDisposables: DisposableStore;
	readonly templateDisposable: IDisposable;
}

class ArtifactRenderer implements ICompressibleTreeRenderer<SCMArtifactTreeElement | IResourceNode<SCMArtifactTreeElement, SCMArtifactGroupTreeElement>, FuzzyScore, ArtifactTemplate> {

	static readonly TEMPLATE_ID = 'artifact';
	get templateId(): string { return ArtifactRenderer.TEMPLATE_ID; }

	constructor(
		private readonly actionViewItemProvider: IActionViewItemProvider,
		@IContextMenuService private readonly _contextMenuService: IContextMenuService,
		@IContextKeyService private readonly _contextKeyService: IContextKeyService,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
		@IMenuService private readonly _menuService: IMenuService,
		@ICommandService private readonly _commandService: ICommandService,
		@ISCMViewService private readonly _scmViewService: ISCMViewService,
		@ITelemetryService private readonly _telemetryService: ITelemetryService
	) { }

	renderTemplate(container: HTMLElement): ArtifactTemplate {
		const element = append(container, $('.scm-artifact'));
		const icon = append(element, $('.icon'));
		const label = new IconLabel(element, { supportIcons: false });

		const timestampContainer = append(element, $('.timestamp-container'));
		const timestamp = append(timestampContainer, $('.timestamp'));

		const actionsContainer = append(element, $('.actions'));
		const actionBar = new WorkbenchToolBar(actionsContainer, { actionViewItemProvider: this.actionViewItemProvider }, this._menuService, this._contextKeyService, this._contextMenuService, this._keybindingService, this._commandService, this._telemetryService);

		return { icon, label, timestampContainer, timestamp, actionBar, elementDisposables: new DisposableStore(), templateDisposable: combinedDisposable(label, actionBar) };
	}

	renderElement(nodeOrElement: ITreeNode<SCMArtifactTreeElement | IResourceNode<SCMArtifactTreeElement, SCMArtifactGroupTreeElement>, FuzzyScore>, index: number, templateData: ArtifactTemplate): void {
		const artifactOrFolder = nodeOrElement.element;

		// Label
		if (isSCMArtifactTreeElement(artifactOrFolder)) {
			// Artifact
			const artifactGroup = artifactOrFolder.group;
			const artifact = artifactOrFolder.artifact;

			const artifactIcon = artifact.icon ?? artifactOrFolder.group.icon;
			templateData.icon.className = ThemeIcon.isThemeIcon(artifactIcon)
				? `icon ${ThemeIcon.asClassName(artifactIcon)}`
				: '';

			const artifactLabel = artifactGroup.supportsFolders
				? artifact.name.split('/').pop() ?? artifact.name
				: artifact.name;
			templateData.label.setLabel(artifactLabel, artifact.description);

			templateData.timestamp.textContent = artifact.timestamp ? fromNow(artifact.timestamp) : '';
			templateData.timestampContainer.classList.toggle('duplicate', artifactOrFolder.hideTimestamp);
			templateData.timestampContainer.style.display = '';
		} else if (isSCMArtifactNode(artifactOrFolder)) {
			// Folder
			templateData.icon.className = `icon ${ThemeIcon.asClassName(Codicon.folder)}`;
			templateData.label.setLabel(basename(artifactOrFolder.uri));

			templateData.timestamp.textContent = '';
			templateData.timestampContainer.classList.remove('duplicate');
			templateData.timestampContainer.style.display = 'none';
		}

		// Actions
		this._renderActionBar(artifactOrFolder, templateData);
	}

	renderCompressedElements(node: ITreeNode<ICompressedTreeNode<SCMArtifactTreeElement | IResourceNode<SCMArtifactTreeElement, SCMArtifactGroupTreeElement>>, FuzzyScore>, index: number, templateData: ArtifactTemplate, details?: ITreeElementRenderDetails): void {
		const compressed = node.element;
		const artifactOrFolder = compressed.elements[compressed.elements.length - 1];

		// Label
		if (isSCMArtifactTreeElement(artifactOrFolder)) {
			// Artifact
			const artifact = artifactOrFolder.artifact;

			const artifactIcon = artifact.icon ?? artifactOrFolder.group.icon;
			templateData.icon.className = ThemeIcon.isThemeIcon(artifactIcon)
				? `icon ${ThemeIcon.asClassName(artifactIcon)}`
				: '';

			templateData.label.setLabel(artifact.name, artifact.description);

			templateData.timestamp.textContent = artifact.timestamp ? fromNow(artifact.timestamp) : '';
			templateData.timestampContainer.classList.toggle('duplicate', artifactOrFolder.hideTimestamp);
			templateData.timestampContainer.style.display = '';
		} else if (isSCMArtifactNode(artifactOrFolder)) {
			// Folder
			templateData.icon.className = `icon ${ThemeIcon.asClassName(Codicon.folder)}`;
			templateData.label.setLabel(artifactOrFolder.uri.fsPath.substring(1));

			templateData.timestamp.textContent = '';
			templateData.timestampContainer.classList.remove('duplicate');
			templateData.timestampContainer.style.display = 'none';
		}

		// Actions
		this._renderActionBar(artifactOrFolder, templateData);
	}

	private _renderActionBar(artifactOrFolder: SCMArtifactTreeElement | IResourceNode<SCMArtifactTreeElement, SCMArtifactGroupTreeElement>, templateData: ArtifactTemplate): void {
		if (isSCMArtifactTreeElement(artifactOrFolder)) {
			consoleObservableLogger.debug(`>>> Entering _renderActionBar(artifactOrFolder=${artifactOrFolder},templateData=${templateData})`);
			const artifact = artifactOrFolder.artifact;
			const provider = artifactOrFolder.repository.provider;
			const repositoryMenus = this._scmViewService.menus.getRepositoryMenus(provider);
			consoleObservableLogger.debug(`_renderActionBar(artifactOrFolder=${artifactOrFolder},templateData=${templateData}): repositoryMenus → ${repositoryMenus}`);
			templateData.elementDisposables.add(connectPrimaryMenu(repositoryMenus.getArtifactMenu(artifactOrFolder.group, artifact), primary => {
				templateData.actionBar.setActions(primary);
			}, 'inline', provider));
			consoleObservableLogger.debug(`<<< Exiting _renderActionBar(artifactOrFolder=${artifactOrFolder},templateData=${templateData})`);
			templateData.actionBar.context = artifact;
		} else if (ResourceTree.isResourceNode(artifactOrFolder)) {
			templateData.actionBar.setActions([]);
			templateData.actionBar.context = undefined;
		}
	}

	disposeElement(element: ITreeNode<SCMArtifactTreeElement | IResourceNode<SCMArtifactTreeElement, SCMArtifactGroupTreeElement>, FuzzyScore>, index: number, templateData: ArtifactTemplate, details?: ITreeElementRenderDetails): void {
		templateData.elementDisposables.clear();
	}

	disposeTemplate(templateData: ArtifactTemplate): void {
		templateData.elementDisposables.dispose();
		templateData.templateDisposable.dispose();
	}
}

class RepositoryTreeDataSource extends Disposable implements IAsyncDataSource<ISCMViewService, TreeElement> {
	constructor(@ISCMViewService private readonly scmViewService: ISCMViewService) {
		super();
	}

	async getChildren(inputOrElement: ISCMViewService | TreeElement): Promise<Iterable<TreeElement>> {
		if (this.scmViewService.explorerEnabledConfig.get() === false) {
			consoleObservableLogger.debug(`>>> Entering getChildren(inputOrElement=${inputOrElement})`);
			const parentId = isSCMRepository(inputOrElement)
				? inputOrElement.provider.id
				: undefined;

			consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): parentId → ${parentId}`);
			const repositories = this.scmViewService.repositories
				.filter(r => r.provider.parentId === parentId);

			consoleObservableLogger.debug(`<<< Exiting getChildren(inputOrElement=${inputOrElement})`);
			return repositories;
		}

		// Explorer mode
		if (inputOrElement instanceof SCMViewService) {
			// Get all top level repositories
			const repositories = this.scmViewService.repositories
				.filter(r => r.provider.parentId === undefined);

			consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): repositories → ${repositories}`);
			// Check whether there are any child repositories
			if (repositories.length !== this.scmViewService.repositories.length) {
				for (const repository of repositories) {
					const childRepositories = this.scmViewService.repositories
						.filter(r => r.provider.parentId === repository.provider.id);

					consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): childRepositories → ${childRepositories}`);
					if (childRepositories.length === 0) {
						continue;
					}

					// Insert child repositories right after the parent
					const repositoryIndex = repositories.indexOf(repository);
					consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): repositoryIndex → ${repositoryIndex}`);
					repositories.splice(repositoryIndex + 1, 0, ...childRepositories);
				}
			}

			return repositories;
		} else if (isSCMRepository(inputOrElement)) {
			const artifactGroups = await inputOrElement.provider.artifactProvider.get()?.provideArtifactGroups() ?? [];
			return artifactGroups.map(group => ({
				repository: inputOrElement,
				artifactGroup: group,
				type: 'artifactGroup'
			}));
		} else if (isSCMArtifactGroupTreeElement(inputOrElement)) {
			consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): artifactGroups → ${artifactGroups}`);
			const repository = inputOrElement.repository;
			const artifacts = await repository.provider.artifactProvider.get()?.provideArtifacts(inputOrElement.artifactGroup.id) ?? [];
			consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): artifacts → ${artifacts}`);

			if (inputOrElement.artifactGroup.supportsFolders) {
				// Resource tree for artifacts
				const artifactsTree = new ResourceTree<SCMArtifactTreeElement, SCMArtifactGroupTreeElement>(inputOrElement);
				consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): artifactsTree → ${artifactsTree}`);
				for (let index = 0; index < artifacts.length; index++) {
					const artifact = artifacts[index];
					const artifactUri = URI.from({ scheme: 'scm-artifact', path: artifact.name });
					consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): artifactUri → ${artifactUri}`);
					const artifactDirectory = artifact.id.lastIndexOf('/') > 0
						? artifact.id.substring(0, artifact.id.lastIndexOf('/'))
						: artifact.id;

					consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): artifactDirectory → ${artifactDirectory}`);
					const prevArtifact = index > 0 ? artifacts[index - 1] : undefined;
					const prevArtifactDirectory = prevArtifact && prevArtifact.id.lastIndexOf('/') > 0
						? prevArtifact.id.substring(0, prevArtifact.id.lastIndexOf('/'))
						: prevArtifact?.id;

					const hideTimestamp = index > 0 &&
						artifact.timestamp !== undefined &&
						prevArtifact?.timestamp !== undefined &&
						artifactDirectory === prevArtifactDirectory &&
						fromNow(prevArtifact.timestamp) === fromNow(artifact.timestamp);
						consoleObservableLogger.debug(`getChildren(inputOrElement=${inputOrElement}): prevArtifactDirectory → ${prevArtifactDirectory}`);

					artifactsTree.add(artifactUri, {
						repository,
						group: inputOrElement.artifactGroup,
						artifact,
						hideTimestamp,
						type: 'artifact'
					});
				}

				return Iterable.map(artifactsTree.root.children, node => node.element ?? node);
			}

			// Flat list of artifacts
			return artifacts.map((artifact, index, artifacts) => ({
				repository,
				group: inputOrElement.artifactGroup,
				artifact,
				hideTimestamp: index > 0 &&
					artifact.timestamp !== undefined &&
					artifacts[index - 1].timestamp !== undefined &&
					fromNow(artifacts[index - 1].timestamp!) === fromNow(artifact.timestamp),
				type: 'artifact'
			} satisfies SCMArtifactTreeElement));
		} else if (isSCMArtifactNode(inputOrElement)) {
			return Iterable.map(inputOrElement.children,
				node => node.element && node.childrenCount === 0 ? node.element : node);
		}

		return [];
	}

	hasChildren(inputOrElement: ISCMViewService | TreeElement): boolean {
		if (this.scmViewService.explorerEnabledConfig.get() === false) {
			consoleObservableLogger.debug(`>>> Entering hasChildren(inputOrElement=${inputOrElement})`);
			const parentId = isSCMRepository(inputOrElement)
				? inputOrElement.provider.id
				: undefined;

			consoleObservableLogger.debug(`hasChildren(inputOrElement=${inputOrElement}): parentId → ${parentId}`);
			const repositories = this.scmViewService.repositories
				.filter(r => r.provider.parentId === parentId);

			consoleObservableLogger.debug(`hasChildren(inputOrElement=${inputOrElement}): repositories → ${repositories}`);
			consoleObservableLogger.debug(`<<< Exiting hasChildren(inputOrElement=${inputOrElement})`);
			return repositories.length > 0;
		}

		// Explorer mode
		if (inputOrElement instanceof SCMViewService) {
			return this.scmViewService.repositories.length > 0;
		} else if (isSCMRepository(inputOrElement)) {
			return true;
		} else if (isSCMArtifactGroupTreeElement(inputOrElement)) {
			return true;
		} else if (isSCMArtifactTreeElement(inputOrElement)) {
			return false;
		} else if (isSCMArtifactNode(inputOrElement)) {
			return inputOrElement.childrenCount > 0;
		} else {
			return false;
		}
	}
}

class RepositoryTreeIdentityProvider implements IIdentityProvider<TreeElement> {
	getId(element: TreeElement): string {
		if (isSCMRepository(element)) {
			consoleObservableLogger.debug(`>>> Entering getId(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting getId(element=${element})`);
			return `repo:${element.provider.id}`;
		} else if (isSCMArtifactGroupTreeElement(element)) {
			return `artifactGroup:${element.repository.provider.id}/${element.artifactGroup.id}`;
		} else if (isSCMArtifactTreeElement(element)) {
			return `artifact:${element.repository.provider.id}/${element.group.id}/${element.artifact.id}`;
		} else if (isSCMArtifactNode(element)) {
			return `artifactFolder:${element.context.repository.provider.id}/${element.context.artifactGroup.id}/${element.uri.fsPath}`;
		} else {
			throw new Error('Invalid tree element');
		}
	}
}

class RepositoriesTreeCompressionDelegate implements ITreeCompressionDelegate<TreeElement> {
	isIncompressible(element: TreeElement): boolean {
		if (ResourceTree.isResourceNode(element)) {
			consoleObservableLogger.debug(`>>> Entering isIncompressible(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting isIncompressible(element=${element})`);
			return element.childrenCount > 1;
		} else {
			return true;
		}
	}
}

export class SCMRepositoriesViewPane extends ViewPane {

	private tree!: WorkbenchCompressibleAsyncDataTree<ISCMViewService, TreeElement>;
	private treeDataSource!: RepositoryTreeDataSource;
	private treeIdentityProvider!: RepositoryTreeIdentityProvider;
	private readonly treeOperationSequencer = new Sequencer();
	private readonly updateChildrenThrottler = new Throttler();

	private readonly visibleCountObs: IObservable<number>;
	private readonly providerCountBadgeObs: IObservable<'hidden' | 'auto' | 'visible'>;

	private readonly visibilityDisposables = new DisposableStore();
	private readonly repositoryDisposables = new DisposableMap<ISCMRepository>();

	constructor(
		options: IViewPaneOptions,
		@ISCMService private readonly scmService: ISCMService,
		@ISCMViewService private readonly scmViewService: ISCMViewService,
		@IKeybindingService keybindingService: IKeybindingService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@ICommandService private readonly commandService: ICommandService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IConfigurationService configurationService: IConfigurationService,
		@IOpenerService openerService: IOpenerService,
		@IThemeService themeService: IThemeService,
		@IHoverService hoverService: IHoverService,
		@IStorageService private readonly storageService: IStorageService
	) {
		super({ ...options, titleMenuId: MenuId.SCMSourceControlTitle }, keybindingService, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options},scmService=${scmService},scmViewService=${scmViewService},keybindingService=${keybindingService},contextMenuService=${contextMenuService},commandService=${commandService},instantiationService=${instantiationService},viewDescriptorService=${viewDescriptorService},contextKeyService=${contextKeyService},configurationService=${configurationService},openerService=${openerService},themeService=${themeService},hoverService=${hoverService},storageService=${storageService})`);

		this.visibleCountObs = observableConfigValue('scm.repositories.visible', 10, this.configurationService);
		this.providerCountBadgeObs = observableConfigValue<'hidden' | 'auto' | 'visible'>('scm.providerCountBadge', 'hidden', this.configurationService);

		this.storageService.onWillSaveState(() => {
			this.storeTreeViewState();
		}, this, this._store);

		this._register(this.updateChildrenThrottler);
		consoleObservableLogger.debug(`<<< Exiting constructor(options=${options},scmService=${scmService},scmViewService=${scmViewService},keybindingService=${keybindingService},contextMenuService=${contextMenuService},commandService=${commandService},instantiationService=${instantiationService},viewDescriptorService=${viewDescriptorService},contextKeyService=${contextKeyService},configurationService=${configurationService},openerService=${openerService},themeService=${themeService},hoverService=${hoverService},storageService=${storageService})`);
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);

		const treeContainer = append(container, $('.scm-view.scm-repositories-view'));
		consoleObservableLogger.debug(`renderBody(container=${container}): treeContainer → ${treeContainer}`);

		// scm.providerCountBadge setting
		this._register(autorun(reader => {
			consoleObservableLogger.debug(`>>> Entering renderBody(container=${container})`);
			const providerCountBadge = this.providerCountBadgeObs.read(reader);
			treeContainer.classList.toggle('hide-provider-counts', providerCountBadge === 'hidden');
			consoleObservableLogger.debug(`renderBody(container=${container}): providerCountBadge → ${providerCountBadge}`);
			consoleObservableLogger.debug(`<<< Exiting renderBody(container=${container})`);
			treeContainer.classList.toggle('auto-provider-counts', providerCountBadge === 'auto');
		}));

		const viewState = this.loadTreeViewState();
		consoleObservableLogger.debug(`renderBody(container=${container}): viewState → ${viewState}`);
		this.createTree(treeContainer, viewState);

		this.onDidChangeBodyVisibility(async visible => {
			if (!visible) {
				this.visibilityDisposables.clear();
				return;
			}

			this.treeOperationSequencer.queue(async () => {
				// Initial rendering
				await this.tree.setInput(this.scmViewService, viewState);

				// scm.repositories.visible setting
				this.visibilityDisposables.add(autorun(reader => {
					const visibleCount = this.visibleCountObs.read(reader);
					this.updateBodySize(this.tree.contentHeight, visibleCount);
				}));

				// scm.repositories.explorer setting
				this.visibilityDisposables.add(runOnChange(this.scmViewService.explorerEnabledConfig, async () => {
					await this.updateChildren();
					this.updateBodySize(this.tree.contentHeight);

					// If we only have one repository, expand it
					if (this.scmViewService.repositories.length === 1) {
						await this.treeOperationSequencer.queue(() =>
							this.tree.expand(this.scmViewService.repositories[0]));
					}
				}));

				// Update tree selection
				const onDidChangeVisibleRepositoriesSignal = observableSignalFromEvent(
					this, this.scmViewService.onDidChangeVisibleRepositories);

				this.visibilityDisposables.add(autorun(async reader => {
					onDidChangeVisibleRepositoriesSignal.read(reader);
					await this.treeOperationSequencer.queue(() => this.updateTreeSelection());
				}));

				// Add/Remove event handlers
				this.scmService.onDidAddRepository(this.onDidAddRepository, this, this.visibilityDisposables);
				this.scmService.onDidRemoveRepository(this.onDidRemoveRepository, this, this.visibilityDisposables);
				for (const repository of this.scmService.repositories) {
					this.onDidAddRepository(repository);
				}

				// Expand repository if there is only one
				this.visibilityDisposables.add(autorun(async reader => {
					const explorerEnabledConfig = this.scmViewService.explorerEnabledConfig.read(reader);
					const didFinishLoadingRepositories = this.scmViewService.didFinishLoadingRepositories.read(reader);

					if (viewState === undefined && explorerEnabledConfig && didFinishLoadingRepositories && this.scmViewService.repositories.length === 1) {
						await this.treeOperationSequencer.queue(() =>
							this.tree.expand(this.scmViewService.repositories[0]));
					}
				}));
			});
		}, this, this._store);
	}

	protected override layoutBody(height: number, width: number): void {
		consoleObservableLogger.debug(`>>> Entering layoutBody(height=${height},width=${width})`);
		super.layoutBody(height, width);
		this.tree.layout(height, width);
		consoleObservableLogger.debug(`<<< Exiting layoutBody(height=${height},width=${width})`);
	}

	override focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		super.focus();
		this.tree.domFocus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	private createTree(container: HTMLElement, viewState?: IAsyncDataTreeViewState): void {
		this.treeIdentityProvider = new RepositoryTreeIdentityProvider();
		this.treeDataSource = this.instantiationService.createInstance(RepositoryTreeDataSource);
		this._register(this.treeDataSource);

		this.tree = this.instantiationService.createInstance(
			WorkbenchCompressibleAsyncDataTree,
			'SCM Repositories',
			container,
			new ListDelegate(),
			new RepositoriesTreeCompressionDelegate(),
			[
				this.instantiationService.createInstance(RepositoryRenderer, MenuId.SCMSourceControlInline, getActionViewItemProvider(this.instantiationService)),
				this.instantiationService.createInstance(ArtifactGroupRenderer, getActionViewItemProvider(this.instantiationService)),
				this.instantiationService.createInstance(ArtifactRenderer, getActionViewItemProvider(this.instantiationService))
			],
			this.treeDataSource,
			{
				identityProvider: this.treeIdentityProvider,
				horizontalScrolling: false,
				collapseByDefault: (e: unknown) => {
					consoleObservableLogger.debug(`>>> Entering createTree(container=${container},viewState=${viewState})`);
					if (this.scmViewService.explorerEnabledConfig.get() === false) {
						if (isSCMRepository(e) && e.provider.parentId === undefined) {
							return false;
						}
						return true;
					}

					// Explorer mode
					if (viewState?.expanded && (isSCMRepository(e) || isSCMArtifactGroupTreeElement(e) || isSCMArtifactTreeElement(e))) {
						// Only expand repositories/artifact groups/artifacts that were expanded before
						return viewState.expanded.indexOf(this.treeIdentityProvider.getId(e)) === -1;
					} else if (isSCMArtifactNode(e)) {
						// Only expand artifact folders as they are compressed by default
						return !(e.childrenCount === 1 && Iterable.first(e.children)?.element === undefined);
					} else {
						return true;
					consoleObservableLogger.debug(`<<< Exiting createTree(container=${container},viewState=${viewState})`);
					}
				},
				compressionEnabled: true,
				overrideStyles: this.getLocationBasedColors().listOverrideStyles,
				multipleSelectionSupport: this.scmViewService.selectionModeConfig.get() === 'multiple',
				expandOnDoubleClick: true,
				expandOnlyOnTwistieClick: true,
				accessibilityProvider: {
					getAriaLabel(element: TreeElement): string {
						if (isSCMRepository(element)) {
							consoleObservableLogger.debug(`>>> Entering getAriaLabel(element=${element})`);
							consoleObservableLogger.debug(`<<< Exiting getAriaLabel(element=${element})`);
							return element.provider.label;
						} else if (isSCMArtifactGroupTreeElement(element)) {
							return element.artifactGroup.name;
						} else if (isSCMArtifactTreeElement(element)) {
							return element.artifact.name;
						} else {
							return '';
						}
					},
					getWidgetAriaLabel() {
						consoleObservableLogger.debug('>>> Entering getWidgetAriaLabel()');
						consoleObservableLogger.debug('<<< Exiting getWidgetAriaLabel()');
						return localize('scm', "Source Control Repositories");
					}
				}
			}
		) as WorkbenchCompressibleAsyncDataTree<ISCMViewService, TreeElement>;
		this._register(this.tree);

		this._register(autorun(reader => {
			const selectionMode = this.scmViewService.selectionModeConfig.read(reader);
			consoleObservableLogger.debug(`createTree(container=${container},viewState=${viewState}): selectionMode → ${selectionMode}`);
			this.tree.updateOptions({ multipleSelectionSupport: selectionMode === 'multiple' });
		}));

		this._register(this.tree.onDidOpen(this.onTreeDidOpen, this));
		this._register(this.tree.onDidChangeSelection(this.onTreeSelectionChange, this));
		this._register(this.tree.onDidChangeFocus(this.onTreeDidChangeFocus, this));
		this._register(this.tree.onDidFocus(this.onDidTreeFocus, this));
		this._register(this.tree.onContextMenu(this.onTreeContextMenu, this));
		this._register(this.tree.onDidChangeContentHeight(this.onTreeContentHeightChange, this));
	}

	private async onDidAddRepository(repository: ISCMRepository): Promise<void> {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`onDidAddRepository(repository=${repository}): disposables → ${disposables}`);

		// Artifact group changed
		disposables.add(autorun(async reader => {
			consoleObservableLogger.debug(`>>> Entering onDidAddRepository(repository=${repository})`);
			const explorerEnabled = this.scmViewService.explorerEnabledConfig.read(reader);
			const artifactsProvider = repository.provider.artifactProvider.read(reader);
			consoleObservableLogger.debug(`onDidAddRepository(repository=${repository}): explorerEnabled → ${explorerEnabled}`);
			consoleObservableLogger.debug(`onDidAddRepository(repository=${repository}): artifactsProvider → ${artifactsProvider}`);
			if (!explorerEnabled || !artifactsProvider) {
				return;
			}

			reader.store.add(artifactsProvider.onDidChangeArtifacts(async groups => {
				await this.updateRepository(repository);
			consoleObservableLogger.debug(`<<< Exiting onDidAddRepository(repository=${repository})`);
			}));
		}));

		// HistoryItemRef changed
		disposables.add(autorun(async reader => {
			const historyProvider = repository.provider.historyProvider.read(reader);
			consoleObservableLogger.debug(`onDidAddRepository(repository=${repository}): historyProvider → ${historyProvider}`);
			if (!historyProvider) {
				return;
			}

			reader.store.add(runOnChange(historyProvider.historyItemRef, async () => {
				await this.updateRepository(repository);
			}));
		}));

		await this.updateRepository(repository);
		this.repositoryDisposables.set(repository, disposables);
	}

	private async onDidRemoveRepository(repository: ISCMRepository): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering onDidRemoveRepository(repository=${repository})`);
		await this.updateRepository(repository);
		this.repositoryDisposables.deleteAndDispose(repository);
		consoleObservableLogger.debug(`<<< Exiting onDidRemoveRepository(repository=${repository})`);
	}

	private onTreeDidOpen(e: IOpenEvent<TreeElement | undefined>): void {
		if (!e.element || !isSCMArtifactTreeElement(e.element) || !e.element.artifact.command) {
			consoleObservableLogger.debug(`>>> Entering onTreeDidOpen(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onTreeDidOpen(e=${e})`);
			return;
		}

		this.commandService.executeCommand(e.element.artifact.command.id, e.element.repository.provider, e.element.artifact);
	}

	private onTreeContextMenu(e: ITreeContextMenuEvent<TreeElement>): void {
		if (!e.element) {
			consoleObservableLogger.debug(`>>> Entering onTreeContextMenu(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onTreeContextMenu(e=${e})`);
			return;
		}

		if (isSCMRepository(e.element)) {
			// Repository
			const provider = e.element.provider;
			const menus = this.scmViewService.menus.getRepositoryMenus(provider);
			const menu = menus.getRepositoryContextMenu(e.element);
			const actions = collectContextMenuActions(menu);

			const disposables = new DisposableStore();
			consoleObservableLogger.debug(`onTreeContextMenu(e=${e}): disposables → ${disposables}`);
			const actionRunner = new RepositoryActionRunner(() => {
				return this.getTreeSelection();
			});
			disposables.add(actionRunner);
			consoleObservableLogger.debug(`onTreeContextMenu(e=${e}): actionRunner → ${actionRunner}`);
			disposables.add(actionRunner.onWillRun(() => this.tree.domFocus()));

			this.contextMenuService.showContextMenu({
				actionRunner,
				getAnchor: () => e.anchor,
				getActions: () => actions,
				getActionsContext: () => provider,
				onHide: () => disposables.dispose()
			});
		} else if (isSCMArtifactTreeElement(e.element)) {
			// Artifact
			const provider = e.element.repository.provider;
			const artifact = e.element.artifact;

			const menus = this.scmViewService.menus.getRepositoryMenus(provider);
			const menu = menus.getArtifactMenu(e.element.group, artifact);
			consoleObservableLogger.debug(`onTreeContextMenu(e=${e}): menus → ${menus}`);
			const actions = collectContextMenuActions(menu, provider);

			this.contextMenuService.showContextMenu({
				getAnchor: () => e.anchor,
				getActions: () => actions,
				getActionsContext: () => artifact
			});
		}
	}

	private onTreeSelectionChange(e: ITreeEvent<TreeElement>): void {
		if (e.browserEvent && e.elements.length > 0) {
			consoleObservableLogger.debug(`>>> Entering onTreeSelectionChange(e=${e})`);
			const scrollTop = this.tree.scrollTop;

			if (e.elements.every(e => isSCMRepository(e))) {
				this.scmViewService.visibleRepositories = e.elements;
			} else if (e.elements.every(e => isSCMArtifactGroupTreeElement(e) || isSCMArtifactTreeElement(e))) {
				this.scmViewService.visibleRepositories = e.elements.map(e => e.repository);
			}

			this.tree.scrollTop = scrollTop;
			consoleObservableLogger.debug(`<<< Exiting onTreeSelectionChange(e=${e})`);
		}
	}

	private onTreeDidChangeFocus(e: ITreeEvent<TreeElement>): void {
		if (e.browserEvent && e.elements.length > 0) {
			consoleObservableLogger.debug(`>>> Entering onTreeDidChangeFocus(e=${e})`);
			if (isSCMRepository(e.elements[0])) {
				this.scmViewService.focus(e.elements[0]);
				consoleObservableLogger.debug(`<<< Exiting onTreeDidChangeFocus(e=${e})`);
			}
		}
	}

	private onDidTreeFocus(): void {
		const focused = this.tree.getFocus();
		consoleObservableLogger.debug(`onDidTreeFocus(): focused → ${focused}`);
		consoleObservableLogger.debug('>>> Entering onDidTreeFocus()');
		if (focused.length > 0) {
			if (isSCMRepository(focused[0])) {
				this.scmViewService.focus(focused[0]);
			} else if (isSCMArtifactGroupTreeElement(focused[0]) || isSCMArtifactTreeElement(focused[0])) {
				this.scmViewService.focus(focused[0].repository);
				consoleObservableLogger.debug('<<< Exiting onDidTreeFocus()');
			}
		}
	}

	private onTreeContentHeightChange(height: number): void {
		consoleObservableLogger.debug(`>>> Entering onTreeContentHeightChange(height=${height})`);
		this.updateBodySize(height);

		// Refresh the selection
		this.treeOperationSequencer.queue(() => this.updateTreeSelection());
		consoleObservableLogger.debug(`<<< Exiting onTreeContentHeightChange(height=${height})`);
	}

	private async updateChildren(element?: TreeElement): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateChildren(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting updateChildren(element=${element})`);
		return this.updateChildrenThrottler.queue(
			() => this.treeOperationSequencer.queue(async () => {
				if (element && this.tree.hasNode(element)) {
					await this.tree.updateChildren(element, true);
				} else {
					await this.tree.updateChildren(undefined, true);
				}
			})
		);
	}

	private async expand(element: TreeElement): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering expand(element=${element})`);
		await this.treeOperationSequencer.queue(() => this.tree.expand(element, true));
		consoleObservableLogger.debug(`<<< Exiting expand(element=${element})`);
	}

	private async updateRepository(repository: ISCMRepository): Promise<void> {
		if (this.scmViewService.explorerEnabledConfig.get() === false) {
			consoleObservableLogger.debug(`>>> Entering updateRepository(repository=${repository})`);
			if (repository.provider.parentId === undefined) {
				await this.updateChildren();
				return;
			}

			consoleObservableLogger.debug(`<<< Exiting updateRepository(repository=${repository})`);
			await this.updateParentRepository(repository);
		}

		// Explorer mode
		await this.updateChildren();
	}

	private async updateParentRepository(repository: ISCMRepository): Promise<void> {
		const parentRepository = this.scmViewService.repositories
			.find(r => r.provider.id === repository.provider.parentId);
		if (!parentRepository) {
			consoleObservableLogger.debug(`>>> Entering updateParentRepository(repository=${repository})`);
			consoleObservableLogger.debug(`<<< Exiting updateParentRepository(repository=${repository})`);
			return;
		}

		await this.updateChildren(parentRepository);
		await this.expand(parentRepository);
	}

	private updateBodySize(contentHeight: number, visibleCount?: number): void {
		if (this.orientation === Orientation.HORIZONTAL) {
			consoleObservableLogger.debug(`>>> Entering updateBodySize(contentHeight=${contentHeight},visibleCount=${visibleCount})`);
			return;
		}

		if (this.scmViewService.explorerEnabledConfig.get() === false) {
			visibleCount = visibleCount ?? this.visibleCountObs.get();
			const empty = this.scmViewService.repositories.length === 0;
			consoleObservableLogger.debug(`updateBodySize(contentHeight=${contentHeight},visibleCount=${visibleCount}): empty → ${empty}`);
			const size = Math.min(contentHeight / 22, visibleCount) * 22;
			consoleObservableLogger.debug(`updateBodySize(contentHeight=${contentHeight},visibleCount=${visibleCount}): size → ${size}`);

			this.minimumBodySize = visibleCount === 0 ? 22 : size;
			this.maximumBodySize = visibleCount === 0 ? Number.POSITIVE_INFINITY : empty ? Number.POSITIVE_INFINITY : size;
		} else {
			consoleObservableLogger.debug(`updateBodySize(contentHeight=${contentHeight},visibleCount=${visibleCount}): visibleCount → ${visibleCount}`);
			this.minimumBodySize = 120;
			this.maximumBodySize = Number.POSITIVE_INFINITY;
			consoleObservableLogger.debug(`updateBodySize(contentHeight=${contentHeight},visibleCount=${visibleCount}): this.minimumBodySize → ${this.minimumBodySize}`);
		}
	}

	private async updateTreeSelection(): Promise<void> {
		const oldSelection = this.getTreeSelection();
		consoleObservableLogger.debug(`updateTreeSelection(): oldSelection → ${oldSelection}`);
		const oldSet = new Set(oldSelection);
		consoleObservableLogger.debug(`updateTreeSelection(): oldSet → ${oldSet}`);

		const set = new Set(this.scmViewService.visibleRepositories);
		consoleObservableLogger.debug(`updateTreeSelection(): set → ${set}`);
		const added = new Set(Iterable.filter(set, r => !oldSet.has(r)));
		consoleObservableLogger.debug(`updateTreeSelection(): added → ${added}`);
		const removed = new Set(Iterable.filter(oldSet, r => !set.has(r)));
		consoleObservableLogger.debug(`updateTreeSelection(): removed → ${removed}`);

		if (added.size === 0 && removed.size === 0) {
			consoleObservableLogger.debug('>>> Entering updateTreeSelection()');
			consoleObservableLogger.debug('<<< Exiting updateTreeSelection()');
			return;
		}

		const selection = oldSelection.filter(repo => !removed.has(repo));
		consoleObservableLogger.debug(`updateTreeSelection(): selection → ${selection}`);

		for (const repo of this.scmViewService.repositories) {
			if (added.has(repo)) {
				selection.push(repo);
			}
		}

		const visibleSelection = selection
			.filter(s => this.tree.hasNode(s));

		this.tree.setSelection(visibleSelection);

		if (visibleSelection.length > 0 && !this.tree.getFocus().includes(visibleSelection[0])) {
			this.tree.setAnchor(visibleSelection[0]);
			this.tree.setFocus([visibleSelection[0]]);
		}
	}

	private getTreeSelection(): ISCMRepository[] {
		consoleObservableLogger.debug('>>> Entering getTreeSelection()');
		consoleObservableLogger.debug('<<< Exiting getTreeSelection()');
		return this.tree.getSelection()
			.map(e => {
				if (isSCMRepository(e)) {
					return e;
				} else if (isSCMArtifactGroupTreeElement(e) || isSCMArtifactTreeElement(e)) {
					return e.repository;
				} else if (isSCMArtifactNode(e)) {
					return e.context.repository;
				} else {
					throw new Error('Invalid tree element');
				}
			});
	}

	private loadTreeViewState(): IAsyncDataTreeViewState | undefined {
		const storageViewState = this.storageService.get('scm.repositoriesViewState', StorageScope.WORKSPACE);
		consoleObservableLogger.debug(`loadTreeViewState(): storageViewState → ${storageViewState}`);
		consoleObservableLogger.debug('>>> Entering loadTreeViewState()'); const _start = Date.now();
		if (!storageViewState) {
			return undefined;
		}

		try {
			const treeViewState = JSON.parse(storageViewState);
			consoleObservableLogger.debug(`loadTreeViewState(): treeViewState → ${treeViewState}`);
			return treeViewState;
		} catch {
			consoleObservableLogger.info(`loadTreeViewState(): API call took ${Date.now() - _start} ms`);
			consoleObservableLogger.debug('<<< Exiting loadTreeViewState()');
			return undefined;
		}
	}

	private storeTreeViewState(): void {
		if (this.tree) {
			consoleObservableLogger.debug('>>> Entering storeTreeViewState()');
			this.storageService.store('scm.repositoriesViewState', JSON.stringify(this.tree.getViewState()), StorageScope.WORKSPACE, StorageTarget.MACHINE);
			consoleObservableLogger.debug('<<< Exiting storeTreeViewState()');
		}
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.visibilityDisposables.dispose();
		this.repositoryDisposables.dispose();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
