consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Barrier } from '../../../base/common/async.js';
import { isUriComponents, URI, UriComponents } from '../../../base/common/uri.js';
import { Event, Emitter } from '../../../base/common/event.js';
import { IObservable, observableValue, observableValueOpts, transaction } from '../../../base/common/observable.js';
import { IDisposable, DisposableStore, combinedDisposable, dispose, Disposable } from '../../../base/common/lifecycle.js';
import { ISCMService, ISCMRepository, ISCMProvider, ISCMResource, ISCMResourceGroup, ISCMResourceDecorations, IInputValidation, ISCMViewService, InputValidationType, ISCMActionButtonDescriptor } from '../../contrib/scm/common/scm.js';
import { ExtHostContext, MainThreadSCMShape, ExtHostSCMShape, SCMProviderFeatures, SCMRawResourceSplices, SCMGroupFeatures, MainContext, SCMHistoryItemDto, SCMHistoryItemRefsChangeEventDto, SCMHistoryItemRefDto } from '../common/extHost.protocol.js';
import { Command } from '../../../editor/common/languages.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { MarshalledId } from '../../../base/common/marshallingIds.js';
import { ThemeIcon } from '../../../base/common/themables.js';
import { IMarkdownString } from '../../../base/common/htmlContent.js';
import { IQuickDiffService } from '../../contrib/scm/common/quickDiff.js';
import { ISCMHistoryItem, ISCMHistoryItemChange, ISCMHistoryItemRef, ISCMHistoryItemRefsChangeEvent, ISCMHistoryOptions, ISCMHistoryProvider } from '../../contrib/scm/common/history.js';
import { ResourceTree } from '../../../base/common/resourceTree.js';
import { IUriIdentityService } from '../../../platform/uriIdentity/common/uriIdentity.js';
import { IWorkspaceContextService } from '../../../platform/workspace/common/workspace.js';
import { basename } from '../../../base/common/resources.js';
import { ILanguageService } from '../../../editor/common/languages/language.js';
import { IModelService } from '../../../editor/common/services/model.js';
import { ITextModelContentProvider, ITextModelService } from '../../../editor/common/services/resolverService.js';
import { Schemas } from '../../../base/common/network.js';
import { ITextModel } from '../../../editor/common/model.js';
import { structuralEquals } from '../../../base/common/equals.js';
import { historyItemBaseRefColor, historyItemRefColor, historyItemRemoteRefColor } from '../../contrib/scm/browser/scmHistory.js';
import { ColorIdentifier } from '../../../platform/theme/common/colorUtils.js';
import { ISCMArtifact, ISCMArtifactGroup, ISCMArtifactProvider } from '../../contrib/scm/common/artifact.js';

function getIconFromIconDto(iconDto?: UriComponents | { light: UriComponents; dark: UriComponents } | ThemeIcon): URI | { light: URI; dark: URI } | ThemeIcon | undefined {
	if (iconDto === undefined) {
		consoleObservableLogger.debug(`>>> Entering getIconFromIconDto(iconDto=${iconDto})`);
		consoleObservableLogger.debug(`<<< Exiting getIconFromIconDto(iconDto=${iconDto})`);
		return undefined;
	} else if (ThemeIcon.isThemeIcon(iconDto)) {
		return iconDto;
	} else if (isUriComponents(iconDto)) {
		return URI.revive(iconDto);
	} else {
		const icon = iconDto as { light: UriComponents; dark: UriComponents };
		return { light: URI.revive(icon.light), dark: URI.revive(icon.dark) };
	}
}

function toISCMHistoryItem(historyItemDto: SCMHistoryItemDto): ISCMHistoryItem {
	consoleObservableLogger.debug(`>>> Entering toISCMHistoryItem(historyItemDto=${historyItemDto})`);
	const authorIcon = getIconFromIconDto(historyItemDto.authorIcon);

	const references = historyItemDto.references?.map(r => ({
		...r, icon: getIconFromIconDto(r.icon)
	}));

	consoleObservableLogger.debug(`toISCMHistoryItem(historyItemDto=${historyItemDto}): authorIcon → ${authorIcon}`);
	consoleObservableLogger.debug(`<<< Exiting toISCMHistoryItem(historyItemDto=${historyItemDto})`);
	return { ...historyItemDto, authorIcon, references };
}

function toISCMHistoryItemRef(historyItemRefDto?: SCMHistoryItemRefDto, color?: ColorIdentifier): ISCMHistoryItemRef | undefined {
	consoleObservableLogger.debug(`>>> Entering toISCMHistoryItemRef(historyItemRefDto=${historyItemRefDto},color=${color})`);
	consoleObservableLogger.debug(`<<< Exiting toISCMHistoryItemRef(historyItemRefDto=${historyItemRefDto},color=${color})`);
	return historyItemRefDto ? { ...historyItemRefDto, icon: getIconFromIconDto(historyItemRefDto.icon), color: color } : undefined;
}

class SCMInputBoxContentProvider extends Disposable implements ITextModelContentProvider {
	constructor(
		textModelService: ITextModelService,
		private readonly modelService: IModelService,
		private readonly languageService: ILanguageService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(textModelService=${textModelService},modelService=${modelService},languageService=${languageService})`);
		this._register(textModelService.registerTextModelContentProvider(Schemas.vscodeSourceControl, this));
		consoleObservableLogger.debug(`<<< Exiting constructor(textModelService=${textModelService},modelService=${modelService},languageService=${languageService})`);
	}

	async provideTextContent(resource: URI): Promise<ITextModel | null> {
		const existing = this.modelService.getModel(resource);
		if (existing) {
			consoleObservableLogger.debug(`>>> Entering provideTextContent(resource=${resource})`);
			return existing;
		}
		return this.modelService.createModel('', this.languageService.createById('scminput'), resource);
	}
}

class MainThreadSCMResourceGroup implements ISCMResourceGroup {

	readonly resources: ISCMResource[] = [];

	private _resourceTree: ResourceTree<ISCMResource, ISCMResourceGroup> | undefined;
	get resourceTree(): ResourceTree<ISCMResource, ISCMResourceGroup> {
		if (!this._resourceTree) {
			const rootUri = this.provider.rootUri ?? URI.file('/');
			this._resourceTree = new ResourceTree<ISCMResource, ISCMResourceGroup>(this, rootUri, this._uriIdentService.extUri);
			for (const resource of this.resources) {
				this._resourceTree.add(resource.sourceUri, resource);
			}
		}

		return this._resourceTree;
	}

	private readonly _onDidChange = new Emitter<void>();
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private readonly _onDidChangeResources = new Emitter<void>();
	readonly onDidChangeResources = this._onDidChangeResources.event;

	get hideWhenEmpty(): boolean { return !!this.features.hideWhenEmpty; }

	get contextValue(): string | undefined { return this.features.contextValue; }

	constructor(
		private readonly sourceControlHandle: number,
		private readonly handle: number,
		public provider: ISCMProvider,
		public features: SCMGroupFeatures,
		public label: string,
		public id: string,
		public readonly multiDiffEditorEnableViewChanges: boolean,
		private readonly _uriIdentService: IUriIdentityService
	) { }

	toJSON() {
		consoleObservableLogger.debug('>>> Entering toJSON()');
		consoleObservableLogger.debug('<<< Exiting toJSON()');
		return {
			$mid: MarshalledId.ScmResourceGroup,
			sourceControlHandle: this.sourceControlHandle,
			groupHandle: this.handle
		};
	}

	splice(start: number, deleteCount: number, toInsert: ISCMResource[]) {
		consoleObservableLogger.debug(`>>> Entering splice(start=${start},deleteCount=${deleteCount},toInsert=${toInsert})`);
		this.resources.splice(start, deleteCount, ...toInsert);
		this._resourceTree = undefined;

		consoleObservableLogger.debug(`splice(start=${start},deleteCount=${deleteCount},toInsert=${toInsert}): this._resourceTree → ${this._resourceTree}`);
		this._onDidChangeResources.fire();
		consoleObservableLogger.debug(`<<< Exiting splice(start=${start},deleteCount=${deleteCount},toInsert=${toInsert})`);
	}

	$updateGroup(features: SCMGroupFeatures): void {
		consoleObservableLogger.debug(`>>> Entering $updateGroup(features=${features})`);
		this.features = { ...this.features, ...features };
		this._onDidChange.fire();
		consoleObservableLogger.debug(`$updateGroup(features=${features}): this.features → ${this.features}`);
		consoleObservableLogger.debug(`>>> Entering $updateGroup(handle=${handle},features=${features})`);
		consoleObservableLogger.debug(`<<< Exiting $updateGroup(handle=${handle},features=${features})`);
	}

	$updateGroupLabel(label: string): void {
		consoleObservableLogger.debug(`>>> Entering $updateGroupLabel(label=${label})`);
		this.label = label;
		this._onDidChange.fire();
		consoleObservableLogger.debug(`<<< Exiting $updateGroupLabel(label=${label})`);
		consoleObservableLogger.debug(`>>> Entering $updateGroupLabel(handle=${handle},label=${label})`);
		consoleObservableLogger.debug(`<<< Exiting $updateGroupLabel(handle=${handle},label=${label})`);
	}
}

class MainThreadSCMResource implements ISCMResource {

	constructor(
		private readonly proxy: ExtHostSCMShape,
		private readonly sourceControlHandle: number,
		private readonly groupHandle: number,
		private readonly handle: number,
		readonly sourceUri: URI,
		readonly resourceGroup: ISCMResourceGroup,
		readonly decorations: ISCMResourceDecorations,
		readonly contextValue: string | undefined,
		readonly command: Command | undefined,
		readonly multiDiffEditorOriginalUri: URI | undefined,
		readonly multiDiffEditorModifiedUri: URI | undefined,
	) { }

	open(preserveFocus: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering open(preserveFocus=${preserveFocus})`);
		consoleObservableLogger.debug(`<<< Exiting open(preserveFocus=${preserveFocus})`);
		return this.proxy.$executeResourceCommand(this.sourceControlHandle, this.groupHandle, this.handle, preserveFocus);
	}

	toJSON() {
		return {
			$mid: MarshalledId.ScmResource,
			sourceControlHandle: this.sourceControlHandle,
			groupHandle: this.groupHandle,
			handle: this.handle
		};
	}
}

class MainThreadSCMArtifactProvider implements ISCMArtifactProvider {
	private readonly _onDidChangeArtifacts = new Emitter<string[]>();
	readonly onDidChangeArtifacts = this._onDidChangeArtifacts.event;

	private readonly _disposables = new DisposableStore();

	constructor(private readonly proxy: ExtHostSCMShape, private readonly handle: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(ExtHostSCMShape=${ExtHostSCMShape},number=${number})`);
		this._disposables.add(this._onDidChangeArtifacts);
		consoleObservableLogger.debug(`<<< Exiting constructor(ExtHostSCMShape=${ExtHostSCMShape},number=${number})`);
	}

	async provideArtifactGroups(token?: CancellationToken): Promise<ISCMArtifactGroup[] | undefined> {
		const artifactGroups = await this.proxy.$provideArtifactGroups(this.handle, token ?? CancellationToken.None);
		consoleObservableLogger.debug(`<<< Exiting provideArtifactGroups(token=<redacted>)`);
		return artifactGroups?.map(group => ({ ...group, icon: getIconFromIconDto(group.icon) }));
	}

	async provideArtifacts(group: string, token?: CancellationToken): Promise<ISCMArtifact[] | undefined> {
		const artifacts = await this.proxy.$provideArtifacts(this.handle, group, token ?? CancellationToken.None);
		consoleObservableLogger.debug(`<<< Exiting provideArtifacts(group=${group},token=<redacted>)`);
		return artifacts?.map(artifact => ({ ...artifact, icon: getIconFromIconDto(artifact.icon) }));
	}

	$onDidChangeArtifacts(groups: string[]): void {
		this._onDidChangeArtifacts.fire(groups);
		consoleObservableLogger.debug(`<<< Exiting $onDidChangeArtifacts(groups=${groups})`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._disposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

class MainThreadSCMHistoryProvider implements ISCMHistoryProvider {
	private readonly _historyItemRef = observableValueOpts<ISCMHistoryItemRef | undefined>({
		owner: this,
		equalsFn: structuralEquals
	}, undefined);
	get historyItemRef(): IObservable<ISCMHistoryItemRef | undefined> { return this._historyItemRef; }

	private readonly _historyItemRemoteRef = observableValueOpts<ISCMHistoryItemRef | undefined>({
		owner: this,
		equalsFn: structuralEquals
	}, undefined);
	get historyItemRemoteRef(): IObservable<ISCMHistoryItemRef | undefined> { return this._historyItemRemoteRef; }

	private readonly _historyItemBaseRef = observableValueOpts<ISCMHistoryItemRef | undefined>({
		owner: this,
		equalsFn: structuralEquals
	}, undefined);
	get historyItemBaseRef(): IObservable<ISCMHistoryItemRef | undefined> { return this._historyItemBaseRef; }

	private readonly _historyItemRefChanges = observableValue<ISCMHistoryItemRefsChangeEvent>(this, { added: [], modified: [], removed: [], silent: false });
	get historyItemRefChanges(): IObservable<ISCMHistoryItemRefsChangeEvent> { return this._historyItemRefChanges; }

	constructor(private readonly proxy: ExtHostSCMShape, private readonly handle: number) { }

	async resolveHistoryItem(historyItemId: string, token?: CancellationToken): Promise<ISCMHistoryItem | undefined> {
		const historyItem = await this.proxy.$resolveHistoryItem(this.handle, historyItemId, token ?? CancellationToken.None);
		return historyItem ? toISCMHistoryItem(historyItem) : undefined;
	}

	async resolveHistoryItemChatContext(historyItemId: string, token?: CancellationToken): Promise<string | undefined> {
		return this.proxy.$resolveHistoryItemChatContext(this.handle, historyItemId, token ?? CancellationToken.None);
	}

	async resolveHistoryItemChangeRangeChatContext(historyItemId: string, historyItemParentId: string, path: string, token?: CancellationToken): Promise<string | undefined> {
		return this.proxy.$resolveHistoryItemChangeRangeChatContext(this.handle, historyItemId, historyItemParentId, path, token ?? CancellationToken.None);
	}

	async resolveHistoryItemRefsCommonAncestor(historyItemRefs: string[], token: CancellationToken): Promise<string | undefined> {
		return this.proxy.$resolveHistoryItemRefsCommonAncestor(this.handle, historyItemRefs, token ?? CancellationToken.None);
	}

	async provideHistoryItemRefs(historyItemsRefs?: string[], token?: CancellationToken): Promise<ISCMHistoryItemRef[] | undefined> {
		const historyItemRefs = await this.proxy.$provideHistoryItemRefs(this.handle, historyItemsRefs, token ?? CancellationToken.None);
		consoleObservableLogger.debug(`<<< Exiting provideHistoryItemRefs(historyItemsRefs=${historyItemsRefs},token=<redacted>)`);
		return historyItemRefs?.map(ref => ({ ...ref, icon: getIconFromIconDto(ref.icon) }));
	}

	async provideHistoryItems(options: ISCMHistoryOptions, token?: CancellationToken): Promise<ISCMHistoryItem[] | undefined> {
		const historyItems = await this.proxy.$provideHistoryItems(this.handle, options, token ?? CancellationToken.None);
		return historyItems?.map(historyItem => toISCMHistoryItem(historyItem));
	}

	async provideHistoryItemChanges(historyItemId: string, historyItemParentId: string | undefined, token?: CancellationToken): Promise<ISCMHistoryItemChange[] | undefined> {
		const changes = await this.proxy.$provideHistoryItemChanges(this.handle, historyItemId, historyItemParentId, token ?? CancellationToken.None);
		return changes?.map(change => ({
			uri: URI.revive(change.uri),
			originalUri: change.originalUri && URI.revive(change.originalUri),
			modifiedUri: change.modifiedUri && URI.revive(change.modifiedUri)
		}));
	}

	$onDidChangeCurrentHistoryItemRefs(historyItemRef?: SCMHistoryItemRefDto, historyItemRemoteRef?: SCMHistoryItemRefDto, historyItemBaseRef?: SCMHistoryItemRefDto): void {
		transaction(tx => {
			consoleObservableLogger.debug(`>>> Entering $onDidChangeCurrentHistoryItemRefs(historyItemRef=${historyItemRef},historyItemRemoteRef=${historyItemRemoteRef},historyItemBaseRef=${historyItemBaseRef})`);
			this._historyItemRef.set(toISCMHistoryItemRef(historyItemRef, historyItemRefColor), tx);
			this._historyItemRemoteRef.set(toISCMHistoryItemRef(historyItemRemoteRef, historyItemRemoteRefColor), tx);
			consoleObservableLogger.debug(`<<< Exiting $onDidChangeCurrentHistoryItemRefs(historyItemRef=${historyItemRef},historyItemRemoteRef=${historyItemRemoteRef},historyItemBaseRef=${historyItemBaseRef})`);
			this._historyItemBaseRef.set(toISCMHistoryItemRef(historyItemBaseRef, historyItemBaseRefColor), tx);
		});
	}

	$onDidChangeHistoryItemRefs(historyItemRefs: SCMHistoryItemRefsChangeEventDto): void {
		const added = historyItemRefs.added.map(ref => toISCMHistoryItemRef(ref)!);
		const modified = historyItemRefs.modified.map(ref => toISCMHistoryItemRef(ref)!);
		const removed = historyItemRefs.removed.map(ref => toISCMHistoryItemRef(ref)!);

		this._historyItemRefChanges.set({ added, modified, removed, silent: historyItemRefs.silent }, undefined);
		consoleObservableLogger.debug(`<<< Exiting $onDidChangeHistoryItemRefs(historyItemRefs=${historyItemRefs})`);
	}
}

class MainThreadSCMProvider implements ISCMProvider {

	get id(): string { return `scm${this._handle}`; }
	get parentId(): string | undefined {
		return this._parentHandle !== undefined
			? `scm${this._parentHandle}`
			: undefined;
	}
	get providerId(): string { return this._providerId; }

	readonly groups: MainThreadSCMResourceGroup[] = [];
	private readonly _onDidChangeResourceGroups = new Emitter<void>();
	readonly onDidChangeResourceGroups = this._onDidChangeResourceGroups.event;

	private readonly _onDidChangeResources = new Emitter<void>();
	readonly onDidChangeResources = this._onDidChangeResources.event;

	private readonly _groupsByHandle: { [handle: number]: MainThreadSCMResourceGroup } = Object.create(null);

	// get groups(): ISequence<ISCMResourceGroup> {
	// 	return {
	// 		elements: this._groups,
	// 		onDidSplice: this._onDidSplice.event
	// 	};

	// 	// return this._groups
	// 	// 	.filter(g => g.resources.elements.length > 0 || !g.features.hideWhenEmpty);
	// }


	private features: SCMProviderFeatures = {};

	get handle(): number { return this._handle; }
	get label(): string { return this._label; }
	get rootUri(): URI | undefined { return this._rootUri; }
	get iconPath(): URI | { light: URI; dark: URI } | ThemeIcon | undefined { return this._iconPath; }
	get isHidden(): boolean | undefined { return this._isHidden; }
	get inputBoxTextModel(): ITextModel { return this._inputBoxTextModel; }

	private readonly _contextValue = observableValue<string | undefined>(this, undefined);
	get contextValue(): IObservable<string | undefined> { return this._contextValue; }

	get acceptInputCommand(): Command | undefined { return this.features.acceptInputCommand; }

	private readonly _count = observableValue<number | undefined>(this, undefined);
	get count() { return this._count; }

	private readonly _statusBarCommands = observableValue<readonly Command[] | undefined>(this, undefined);
	get statusBarCommands() { return this._statusBarCommands; }

	private readonly _name: string | undefined;
	get name(): string { return this._name ?? this._label; }

	private readonly _commitTemplate = observableValue<string>(this, '');
	get commitTemplate() { return this._commitTemplate; }

	private readonly _actionButton = observableValue<ISCMActionButtonDescriptor | undefined>(this, undefined);
	get actionButton(): IObservable<ISCMActionButtonDescriptor | undefined> { return this._actionButton; }

	private _quickDiff: IDisposable | undefined;
	private _stagedQuickDiff: IDisposable | undefined;

	private readonly _artifactProvider = observableValue<MainThreadSCMArtifactProvider | undefined>(this, undefined);
	get artifactProvider() { return this._artifactProvider; }

	private readonly _historyProvider = observableValue<MainThreadSCMHistoryProvider | undefined>(this, undefined);
	get historyProvider() { return this._historyProvider; }

	constructor(
		private readonly proxy: ExtHostSCMShape,
		private readonly _handle: number,
		private readonly _parentHandle: number | undefined,
		private readonly _providerId: string,
		private readonly _label: string,
		private readonly _rootUri: URI | undefined,
		private readonly _iconPath: URI | { light: URI; dark: URI } | ThemeIcon | undefined,
		private readonly _isHidden: boolean | undefined,
		private readonly _inputBoxTextModel: ITextModel,
		private readonly _quickDiffService: IQuickDiffService,
		private readonly _uriIdentService: IUriIdentityService,
		private readonly _workspaceContextService: IWorkspaceContextService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(proxy=${proxy},_handle=${_handle},_parentHandle=${_parentHandle},_providerId=${_providerId},_label=${_label},_rootUri=${_rootUri},_iconPath=${_iconPath},_isHidden=${_isHidden},_inputBoxTextModel=${_inputBoxTextModel},_quickDiffService=${_quickDiffService},_uriIdentService=${_uriIdentService},_workspaceContextService=${_workspaceContextService})`);
		if (_rootUri) {
			const folder = this._workspaceContextService.getWorkspaceFolder(_rootUri);
			consoleObservableLogger.debug(`constructor(proxy=${proxy},_handle=${_handle},_parentHandle=${_parentHandle},_providerId=${_providerId},_label=${_label},_rootUri=${_rootUri},_iconPath=${_iconPath},_isHidden=${_isHidden},_inputBoxTextModel=${_inputBoxTextModel},_quickDiffService=${_quickDiffService},_uriIdentService=${_uriIdentService},_workspaceContextService=${_workspaceContextService}): folder → ${folder}`);
			if (folder?.uri.toString() === _rootUri.toString()) {
				this._name = folder.name;
			} else if (_rootUri.path !== '/') {
				this._name = basename(_rootUri);
				consoleObservableLogger.debug(`constructor(proxy=${proxy},_handle=${_handle},_parentHandle=${_parentHandle},_providerId=${_providerId},_label=${_label},_rootUri=${_rootUri},_iconPath=${_iconPath},_isHidden=${_isHidden},_inputBoxTextModel=${_inputBoxTextModel},_quickDiffService=${_quickDiffService},_uriIdentService=${_uriIdentService},_workspaceContextService=${_workspaceContextService}): this._name → ${this._name}`);
			}
		}
	}

	$updateSourceControl(features: SCMProviderFeatures): void {
		this.features = { ...this.features, ...features };

		if (typeof features.commitTemplate !== 'undefined') {
			consoleObservableLogger.debug(`>>> Entering $updateSourceControl(features=${features})`);
			consoleObservableLogger.debug(`$updateSourceControl(features=${features}): this.features → ${this.features}`);
			consoleObservableLogger.debug(`<<< Exiting $updateSourceControl(features=${features})`);
			this._commitTemplate.set(features.commitTemplate, undefined);
		}

		if (typeof features.actionButton !== 'undefined') {
			this._actionButton.set(features.actionButton ?? undefined, undefined);
		}

		if (typeof features.contextValue !== 'undefined') {
			this._contextValue.set(features.contextValue, undefined);
		}

		if (typeof features.count !== 'undefined') {
			this._count.set(features.count, undefined);
		}

		if (typeof features.statusBarCommands !== 'undefined') {
			this._statusBarCommands.set(features.statusBarCommands, undefined);
		}

		if (features.hasQuickDiffProvider && !this._quickDiff) {
			this._quickDiff = this._quickDiffService.addQuickDiffProvider({
				id: `${this._providerId}.quickDiffProvider`,
				label: features.quickDiffLabel ?? this.label,
				rootUri: this.rootUri,
				kind: 'primary',
				getOriginalResource: async (uri: URI) => {
					if (!this.features.hasQuickDiffProvider) {
						return null;
					}

					const result = await this.proxy.$provideOriginalResource(this.handle, uri, CancellationToken.None);
					consoleObservableLogger.debug(`$updateSourceControl(features=${features}): result → ${result}`);
					consoleObservableLogger.debug(`<<< Exiting getOriginalResource(uri=${uri})`);
					return result && URI.revive(result);
				}
			});
		} else if (features.hasQuickDiffProvider === false && this._quickDiff) {
			this._quickDiff.dispose();
			this._quickDiff = undefined;
		}

		consoleObservableLogger.debug(`$updateSourceControl(features=${features}): this._quickDiff → ${this._quickDiff}`);
		if (features.hasSecondaryQuickDiffProvider && !this._stagedQuickDiff) {
			this._stagedQuickDiff = this._quickDiffService.addQuickDiffProvider({
				id: `${this._providerId}.secondaryQuickDiffProvider`,
				label: features.secondaryQuickDiffLabel ?? this.label,
				rootUri: this.rootUri,
				kind: 'secondary',
				getOriginalResource: async (uri: URI) => {
					if (!this.features.hasSecondaryQuickDiffProvider) {
						return null;
					}

					const result = await this.proxy.$provideSecondaryOriginalResource(this.handle, uri, CancellationToken.None);
					consoleObservableLogger.debug(`>>> Entering getOriginalResource(uri=${uri})`);
					return result && URI.revive(result);
				}
			});
		} else if (features.hasSecondaryQuickDiffProvider === false && this._stagedQuickDiff) {
			this._stagedQuickDiff.dispose();
			this._stagedQuickDiff = undefined;
		}

		consoleObservableLogger.debug(`$updateSourceControl(features=${features}): this._stagedQuickDiff → ${this._stagedQuickDiff}`);
		if (features.hasArtifactProvider && !this.artifactProvider.get()) {
			const artifactProvider = new MainThreadSCMArtifactProvider(this.proxy, this.handle);
			consoleObservableLogger.debug(`$updateSourceControl(features=${features}): artifactProvider → ${artifactProvider}`);
			this._artifactProvider.set(artifactProvider, undefined);
		} else if (features.hasArtifactProvider === false && this.artifactProvider.get()) {
			this._artifactProvider.get()?.dispose();
			this._artifactProvider.set(undefined, undefined);
		}

		if (features.hasHistoryProvider && !this.historyProvider.get()) {
			const historyProvider = new MainThreadSCMHistoryProvider(this.proxy, this.handle);
			consoleObservableLogger.debug(`$updateSourceControl(features=${features}): historyProvider → ${historyProvider}`);
			this._historyProvider.set(historyProvider, undefined);
		} else if (features.hasHistoryProvider === false && this.historyProvider.get()) {
			this._historyProvider.set(undefined, undefined);
		}
	}

	$registerGroups(_groups: [number /*handle*/, string /*id*/, string /*label*/, SCMGroupFeatures, /* multiDiffEditorEnableViewChanges */ boolean][]): void {
		const groups = _groups.map(([handle, id, label, features, multiDiffEditorEnableViewChanges]) => {
			consoleObservableLogger.debug(`>>> Entering $registerGroups(_groups=${_groups})`);
			const group = new MainThreadSCMResourceGroup(
				this.handle,
				handle,
				this,
				features,
				label,
				id,
				multiDiffEditorEnableViewChanges,
				this._uriIdentService
			);

			consoleObservableLogger.debug(`$registerGroups(_groups=${_groups}): group → ${group}`);
			this._groupsByHandle[handle] = group;
			consoleObservableLogger.debug(`<<< Exiting $registerGroups(_groups=${_groups})`);
			return group;
		});

		this.groups.splice(this.groups.length, 0, ...groups);
		this._onDidChangeResourceGroups.fire();
	}

	$updateGroup(handle: number, features: SCMGroupFeatures): void {
		const group = this._groupsByHandle[handle];

		if (!group) {
			return;
		}

		group.$updateGroup(features);
		consoleObservableLogger.debug(`<<< Exiting $updateGroup(sourceControlHandle=${sourceControlHandle},groupHandle=${groupHandle},features=${features})`);
	}

	$updateGroupLabel(handle: number, label: string): void {
		const group = this._groupsByHandle[handle];

		if (!group) {
			return;
		}

		group.$updateGroupLabel(label);
	}

	$spliceGroupResourceStates(splices: SCMRawResourceSplices[]): void {
		for (const [groupHandle, groupSlices] of splices) {
			consoleObservableLogger.debug(`>>> Entering $spliceGroupResourceStates(splices=${splices})`);
			const group = this._groupsByHandle[groupHandle];

			if (!group) {
				console.warn(`SCM group ${groupHandle} not found in provider ${this.label}`);
				continue;
			}

			// reverse the splices sequence in order to apply them correctly
			groupSlices.reverse();

			for (const [start, deleteCount, rawResources] of groupSlices) {
				const resources = rawResources.map(rawResource => {
					const [handle, sourceUri, icons, tooltip, strikeThrough, faded, contextValue, command, multiDiffEditorOriginalUri, multiDiffEditorModifiedUri] = rawResource;

					const [light, dark] = icons;
					const icon = ThemeIcon.isThemeIcon(light) ? light : URI.revive(light);
					const iconDark = (ThemeIcon.isThemeIcon(dark) ? dark : URI.revive(dark)) || icon;

					const decorations = {
						icon: icon,
						iconDark: iconDark,
						tooltip,
						strikeThrough,
						faded
					};

					return new MainThreadSCMResource(
						this.proxy,
						this.handle,
						groupHandle,
						handle,
						URI.revive(sourceUri),
						group,
						decorations,
						contextValue || undefined,
						command,
						URI.revive(multiDiffEditorOriginalUri),
						URI.revive(multiDiffEditorModifiedUri),
					);
				});

				group.splice(start, deleteCount, resources);
			consoleObservableLogger.debug(`<<< Exiting $spliceGroupResourceStates(splices=${splices})`);
			}
		}

		this._onDidChangeResources.fire();
	}

	$unregisterGroup(handle: number): void {
		const group = this._groupsByHandle[handle];

		if (!group) {
			consoleObservableLogger.debug(`>>> Entering $unregisterGroup(handle=${handle})`);
			consoleObservableLogger.debug(`<<< Exiting $unregisterGroup(handle=${handle})`);
			return;
		}

		delete this._groupsByHandle[handle];
		this.groups.splice(this.groups.indexOf(group), 1);
		this._onDidChangeResourceGroups.fire();
	}

	async getOriginalResource(uri: URI): Promise<URI | null> {
		if (!this.features.hasQuickDiffProvider) {
			consoleObservableLogger.debug(`>>> Entering getOriginalResource(uri=${uri})`);
			return null;
		}

		const result = await this.proxy.$provideOriginalResource(this.handle, uri, CancellationToken.None);
		consoleObservableLogger.debug(`getOriginalResource(uri=${uri}): result → ${result}`);
		consoleObservableLogger.debug(`<<< Exiting getOriginalResource(uri=${uri})`);
		return result && URI.revive(result);
	}

	$onDidChangeHistoryProviderCurrentHistoryItemRefs(historyItemRef?: SCMHistoryItemRefDto, historyItemRemoteRef?: SCMHistoryItemRefDto, historyItemBaseRef?: SCMHistoryItemRefDto): void {
		const provider = this.historyProvider.get();
		if (!provider) {
			consoleObservableLogger.debug(`>>> Entering $onDidChangeHistoryProviderCurrentHistoryItemRefs(historyItemRef=${historyItemRef},historyItemRemoteRef=${historyItemRemoteRef},historyItemBaseRef=${historyItemBaseRef})`);
			consoleObservableLogger.debug(`<<< Exiting $onDidChangeHistoryProviderCurrentHistoryItemRefs(historyItemRef=${historyItemRef},historyItemRemoteRef=${historyItemRemoteRef},historyItemBaseRef=${historyItemBaseRef})`);
			return;
		}

		provider.$onDidChangeCurrentHistoryItemRefs(historyItemRef, historyItemRemoteRef, historyItemBaseRef);
	}

	$onDidChangeHistoryProviderHistoryItemRefs(historyItemRefs: SCMHistoryItemRefsChangeEventDto): void {
		const provider = this.historyProvider.get();
		if (!provider) {
			return;
		}

		provider.$onDidChangeHistoryItemRefs(historyItemRefs);
		consoleObservableLogger.debug(`<<< Exiting $onDidChangeHistoryProviderHistoryItemRefs(historyItemRefs=${historyItemRefs})`);
	}

	$onDidChangeArtifacts(groups: string[]): void {
		const provider = this.artifactProvider.get();
		if (!provider) {
			return;
		}

		provider.$onDidChangeArtifacts(groups);
	}

	toJSON() {
		return {
			$mid: MarshalledId.ScmProvider,
			handle: this.handle
		};
	}

	dispose(): void {
		this._onDidChangeResourceGroups.dispose();
		this._onDidChangeResources.dispose();
		this._artifactProvider.get()?.dispose();
		this._stagedQuickDiff?.dispose();
		this._quickDiff?.dispose();
	}
}

@extHostNamedCustomer(MainContext.MainThreadSCM)
export class MainThreadSCM implements MainThreadSCMShape {

	private readonly _proxy: ExtHostSCMShape;
	private _repositories = new Map<number, ISCMRepository>();
	private _repositoryBarriers = new Map<number, Barrier>();
	private _repositoryDisposables = new Map<number, IDisposable>();
	private readonly _disposables = new DisposableStore();

	constructor(
		extHostContext: IExtHostContext,
		@ISCMService private readonly scmService: ISCMService,
		@ISCMViewService private readonly scmViewService: ISCMViewService,
		@ILanguageService private readonly languageService: ILanguageService,
		@IModelService private readonly modelService: IModelService,
		@ITextModelService private readonly textModelService: ITextModelService,
		@IQuickDiffService private readonly quickDiffService: IQuickDiffService,
		@IUriIdentityService private readonly _uriIdentService: IUriIdentityService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(extHostContext=${extHostContext},scmService=${scmService},scmViewService=${scmViewService},languageService=${languageService},modelService=${modelService},textModelService=${textModelService},quickDiffService=${quickDiffService},_uriIdentService=${_uriIdentService},workspaceContextService=${workspaceContextService})`);
		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostSCM);

		this._disposables.add(new SCMInputBoxContentProvider(this.textModelService, this.modelService, this.languageService));
		consoleObservableLogger.debug(`<<< Exiting constructor(extHostContext=${extHostContext},scmService=${scmService},scmViewService=${scmViewService},languageService=${languageService},modelService=${modelService},textModelService=${textModelService},quickDiffService=${quickDiffService},_uriIdentService=${_uriIdentService},workspaceContextService=${workspaceContextService})`);
	}

	dispose(): void {
		dispose(this._repositories.values());
		this._repositories.clear();

		dispose(this._repositoryDisposables.values());
		this._repositoryDisposables.clear();

		this._disposables.dispose();
	}

	async $registerSourceControl(handle: number, parentHandle: number | undefined, id: string, label: string, rootUri: UriComponents | undefined, iconPath: UriComponents | { light: UriComponents; dark: UriComponents } | ThemeIcon | undefined, isHidden: boolean | undefined, inputBoxDocumentUri: UriComponents): Promise<void> {
		this._repositoryBarriers.set(handle, new Barrier());

		const inputBoxTextModelRef = await this.textModelService.createModelReference(URI.revive(inputBoxDocumentUri));
		const provider = new MainThreadSCMProvider(this._proxy, handle, parentHandle, id, label, rootUri ? URI.revive(rootUri) : undefined, getIconFromIconDto(iconPath), isHidden, inputBoxTextModelRef.object.textEditorModel, this.quickDiffService, this._uriIdentService, this.workspaceContextService);
		const repository = this.scmService.registerSCMProvider(provider);
		this._repositories.set(handle, repository);

		const disposable = combinedDisposable(
			inputBoxTextModelRef,
			Event.filter(this.scmViewService.onDidFocusRepository, r => r === repository)(_ => this._proxy.$setSelectedSourceControl(handle)),
			repository.input.onDidChange(({ value }) => this._proxy.$onInputBoxValueChange(handle, value))
		);
		this._repositoryDisposables.set(handle, disposable);

		if (this.scmViewService.focusedRepository === repository) {
			setTimeout(() => this._proxy.$setSelectedSourceControl(handle), 0);
		}

		if (repository.input.value) {
			setTimeout(() => this._proxy.$onInputBoxValueChange(handle, repository.input.value), 0);
		}

		this._repositoryBarriers.get(handle)?.open();
	}

	async $updateSourceControl(handle: number, features: SCMProviderFeatures): Promise<void> {
		await this._repositoryBarriers.get(handle)?.wait();
		const repository = this._repositories.get(handle);
		consoleObservableLogger.debug(`$updateSourceControl(handle=${handle},features=${features}): repository → ${repository}`);

		if (!repository) {
			return;
		}

		const provider = repository.provider as MainThreadSCMProvider;
		provider.$updateSourceControl(features);
	}

	async $unregisterSourceControl(handle: number): Promise<void> {
		await this._repositoryBarriers.get(handle)?.wait();
		const repository = this._repositories.get(handle);
		consoleObservableLogger.debug(`$unregisterSourceControl(handle=${handle}): repository → ${repository}`);

		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering $unregisterSourceControl(handle=${handle})`);
			return;
		}

		this._repositoryDisposables.get(handle)!.dispose();
		this._repositoryDisposables.delete(handle);
		const startTime: number = Date.now();

		repository.dispose();
		this._repositories.delete(handle);
		consoleObservableLogger.info(`$unregisterSourceControl(handle)=${handle}: database operation took ${Date.now() - startTime} ms`);
	}

	async $registerGroups(sourceControlHandle: number, groups: [number /*handle*/, string /*id*/, string /*label*/, SCMGroupFeatures, /* multiDiffEditorEnableViewChanges */ boolean][], splices: SCMRawResourceSplices[]): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);

		if (!repository) {
			return;
		}

		const provider = repository.provider as MainThreadSCMProvider;
		provider.$registerGroups(groups);
		provider.$spliceGroupResourceStates(splices);
	}

	async $updateGroup(sourceControlHandle: number, groupHandle: number, features: SCMGroupFeatures): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$updateGroup(sourceControlHandle=${sourceControlHandle},groupHandle=${groupHandle},features=${features}): repository → ${repository}`);

		if (!repository) {
			return;
		}

		const provider = repository.provider as MainThreadSCMProvider;
		provider.$updateGroup(groupHandle, features);
	}

	async $updateGroupLabel(sourceControlHandle: number, groupHandle: number, label: string): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$updateGroupLabel(sourceControlHandle=${sourceControlHandle},groupHandle=${groupHandle},label=${label}): repository → ${repository}`);

		if (!repository) {
			return;
		}

		const provider = repository.provider as MainThreadSCMProvider;
		provider.$updateGroupLabel(groupHandle, label);
	}

	async $spliceResourceStates(sourceControlHandle: number, splices: SCMRawResourceSplices[]): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$spliceResourceStates(sourceControlHandle=${sourceControlHandle},splices=${splices}): repository → ${repository}`);

		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering $spliceResourceStates(sourceControlHandle=${sourceControlHandle},splices=${splices})`);
			return;
		}

		const provider = repository.provider as MainThreadSCMProvider;
		provider.$spliceGroupResourceStates(splices);
	}

	async $unregisterGroup(sourceControlHandle: number, handle: number): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$unregisterGroup(sourceControlHandle=${sourceControlHandle},handle=${handle}): repository → ${repository}`);

		if (!repository) {
			return;
		}

		const provider = repository.provider as MainThreadSCMProvider;
		provider.$unregisterGroup(handle);
	}

	async $setInputBoxValue(sourceControlHandle: number, value: string): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$setInputBoxValue(sourceControlHandle=${sourceControlHandle},value=${value}): repository → ${repository}`);

		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering $setInputBoxValue(sourceControlHandle=${sourceControlHandle},value=${value})`);
			return;
		}

		repository.input.setValue(value, false);
	}

	async $setInputBoxPlaceholder(sourceControlHandle: number, placeholder: string): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$setInputBoxPlaceholder(sourceControlHandle=${sourceControlHandle},placeholder=${placeholder}): repository → ${repository}`);

		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering $setInputBoxPlaceholder(sourceControlHandle=${sourceControlHandle},placeholder=${placeholder})`);
			return;
		}

		repository.input.placeholder = placeholder;
	}

	async $setInputBoxEnablement(sourceControlHandle: number, enabled: boolean): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$setInputBoxEnablement(sourceControlHandle=${sourceControlHandle},enabled=${enabled}): repository → ${repository}`);

		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering $setInputBoxEnablement(sourceControlHandle=${sourceControlHandle},enabled=${enabled})`);
			return;
		}

		repository.input.enabled = enabled;
	}

	async $setInputBoxVisibility(sourceControlHandle: number, visible: boolean): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$setInputBoxVisibility(sourceControlHandle=${sourceControlHandle},visible=${visible}): repository → ${repository}`);

		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering $setInputBoxVisibility(sourceControlHandle=${sourceControlHandle},visible=${visible})`);
			return;
		}

		repository.input.visible = visible;
	}

	async $showValidationMessage(sourceControlHandle: number, message: string | IMarkdownString, type: InputValidationType): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$showValidationMessage(sourceControlHandle=${sourceControlHandle},message=${message},type=${type}): repository → ${repository}`);
		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering $showValidationMessage(sourceControlHandle=${sourceControlHandle},message=${message},type=${type})`);
			return;
		}

		repository.input.showValidationMessage(message, type);
	}

	async $setValidationProviderIsEnabled(sourceControlHandle: number, enabled: boolean): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$setValidationProviderIsEnabled(sourceControlHandle=${sourceControlHandle},enabled=${enabled}): repository → ${repository}`);

		if (!repository) {
			consoleObservableLogger.debug(`>>> Entering $setValidationProviderIsEnabled(sourceControlHandle=${sourceControlHandle},enabled=${enabled})`);
			return;
		}

		if (enabled) {
			repository.input.validateInput = async (value, pos): Promise<IInputValidation | undefined> => {
				const result = await this._proxy.$validateInput(sourceControlHandle, value, pos);
				consoleObservableLogger.debug(`$setValidationProviderIsEnabled(sourceControlHandle=${sourceControlHandle},enabled=${enabled}): result → ${result}`);
				return result && { message: result[0], type: result[1] };
			};
		} else {
			repository.input.validateInput = async () => undefined;
		}
	}

	async $onDidChangeHistoryProviderCurrentHistoryItemRefs(sourceControlHandle: number, historyItemRef?: SCMHistoryItemRefDto, historyItemRemoteRef?: SCMHistoryItemRefDto, historyItemBaseRef?: SCMHistoryItemRefDto): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);
		consoleObservableLogger.debug(`$onDidChangeHistoryProviderCurrentHistoryItemRefs(sourceControlHandle=${sourceControlHandle},historyItemRef=${historyItemRef},historyItemRemoteRef=${historyItemRemoteRef},historyItemBaseRef=${historyItemBaseRef}): repository → ${repository}`);

		if (!repository) {
			return;
		}

		const provider = repository.provider as MainThreadSCMProvider;
		provider.$onDidChangeHistoryProviderCurrentHistoryItemRefs(historyItemRef, historyItemRemoteRef, historyItemBaseRef);
	}

	async $onDidChangeHistoryProviderHistoryItemRefs(sourceControlHandle: number, historyItemRefs: SCMHistoryItemRefsChangeEventDto): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);

		if (!repository) {
			return;
		}

		const provider = repository.provider as MainThreadSCMProvider;
		provider.$onDidChangeHistoryProviderHistoryItemRefs(historyItemRefs);
	}

	async $onDidChangeArtifacts(sourceControlHandle: number, groups: string[]): Promise<void> {
		await this._repositoryBarriers.get(sourceControlHandle)?.wait();
		const repository = this._repositories.get(sourceControlHandle);

		if (!repository) {
			return;
		}

		const provider = repository.provider as MainThreadSCMProvider;
		provider.$onDidChangeArtifacts(groups);
	}
}
