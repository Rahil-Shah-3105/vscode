/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as os from 'os';
import * as path from 'path';
import { Command, commands, Disposable, MessageOptions, Position, QuickPickItem, Range, SourceControlResourceState, TextDocumentShowOptions, TextEditor, Uri, ViewColumn, window, workspace, WorkspaceEdit, WorkspaceFolder, TimelineItem, env, Selection, TextDocumentContentProvider, InputBoxValidationSeverity, TabInputText, TabInputTextMerge, QuickPickItemKind, TextDocument, LogOutputChannel, l10n, Memento, UIKind, QuickInputButton, ThemeIcon, SourceControlHistoryItem, SourceControl, InputBoxValidationMessage, Tab, TabInputNotebook, TabInputNotebookDiff, QuickInputButtonLocation, languages, SourceControlArtifact, ProgressLocation } from 'vscode';
import TelemetryReporter from '@vscode/extension-telemetry';
import type { CommitOptions, RemoteSourcePublisher, Remote, Branch, Ref } from './api/git';
import logger from "./utils/logger.js";
import { ForcePushMode, GitErrorCodes, RefType, Status } from './api/git.constants';
import { Git, GitError, Repository as GitRepository, Stash, Worktree } from './git';
import { Model } from './model';
import { GitResourceGroup, Repository, Resource, ResourceGroupType } from './repository';
import { DiffEditorSelectionHunkToolbarContext, LineChange, applyLineChanges, getIndexDiffInformation, getModifiedRange, getWorkingTreeDiffInformation, intersectDiffWithRange, invertLineChange, toLineChanges, toLineRanges, compareLineChanges } from './staging';
import { fromGitUri, toGitUri, isGitUri, toMergeUris, toMultiFileDiffEditorUris } from './uri';
import { coalesce, DiagnosticSeverityConfig, dispose, fromNow, getHistoryItemDisplayName, getStashDescription, grep, isDefined, isDescendant, isLinuxSnap, isRemote, isWindows, pathEquals, relativePath, subject, toDiagnosticSeverity, truncate } from './util';
import { GitTimelineItem } from './timelineProvider';
import { ApiRepository } from './api/api1';
import { getRemoteSourceActions, pickRemoteSource } from './remoteSource';
import { RemoteSourceAction } from './typings/git-base';
import { CloneManager } from './cloneManager';

abstract class CheckoutCommandItem implements QuickPickItem {
	abstract get label(): string;
	get description(): string { return ''; }
	get alwaysShow(): boolean { return true; }
}

class CreateBranchItem extends CheckoutCommandItem {
	get label(): string { return l10n.t('{0} Create new branch...', '$(plus)'); }
}

class CreateBranchFromItem extends CheckoutCommandItem {
	get label(): string { return l10n.t('{0} Create new branch from...', '$(plus)'); }
}

class CheckoutDetachedItem extends CheckoutCommandItem {
	get label(): string { return l10n.t('{0} Checkout detached...', '$(debug-disconnect)'); }
}

class RefItemSeparator implements QuickPickItem {
	get kind(): QuickPickItemKind { return QuickPickItemKind.Separator; }

	get label(): string {
		switch (this.refType) {
			case RefType.Head:
				return l10n.t('branches');
			case RefType.RemoteHead:
				return l10n.t('remote branches');
			case RefType.Tag:
				return l10n.t('tags');
			default:
				return '';
		}
	}

	constructor(private readonly refType: RefType) { }
}

class RefItem implements QuickPickItem {

	get label(): string {
		switch (this.ref.type) {
			case RefType.Head:
				return `$(git-branch) ${this.ref.name ?? this.shortCommit}`;
			case RefType.RemoteHead:
				return `$(cloud) ${this.ref.name ?? this.shortCommit}`;
			case RefType.Tag:
				return `$(tag) ${this.ref.name ?? this.shortCommit}`;
			default:
				return '';
		}
	}

	get description(): string {
		if (this.ref.commitDetails?.commitDate) {
			return fromNow(this.ref.commitDetails.commitDate, true, true);
		}

		switch (this.ref.type) {
			case RefType.Head:
				return this.shortCommit;
			case RefType.RemoteHead:
				return l10n.t('Remote branch at {0}', this.shortCommit);
			case RefType.Tag:
				return l10n.t('Tag at {0}', this.shortCommit);
			default:
				return '';
		}
	}

	get detail(): string | undefined {
		if (this.ref.commitDetails?.authorName && this.ref.commitDetails?.message) {
			return `${this.ref.commitDetails.authorName}$(circle-small-filled)${this.shortCommit}$(circle-small-filled)${this.ref.commitDetails.message}`;
		}

		return undefined;
	}

	get refId(): string {
		switch (this.ref.type) {
			case RefType.Head:
				return `refs/heads/${this.ref.name}`;
			case RefType.RemoteHead:
				return `refs/remotes/${this.ref.name}`;
			case RefType.Tag:
				return `refs/tags/${this.ref.name}`;
			default:
				throw new Error('Unknown ref type');
		}
	}
	get refName(): string | undefined { return this.ref.name; }
	get refRemote(): string | undefined { return this.ref.remote; }
	get shortCommit(): string { return (this.ref.commit || '').substring(0, this.shortCommitLength); }
	get commitMessage(): string | undefined { return this.ref.commitDetails?.message; }

	private _buttons?: QuickInputButton[];
	get buttons(): QuickInputButton[] | undefined { return this._buttons; }
	set buttons(newButtons: QuickInputButton[] | undefined) { this._buttons = newButtons; }

	constructor(protected readonly ref: Ref, private readonly shortCommitLength: number) { }
}

class BranchItem extends RefItem {
	override get description(): string {
		const description: string[] = [];

		if (typeof this.ref.behind === 'number' && typeof this.ref.ahead === 'number') {
			description.push(`${this.ref.behind}↓ ${this.ref.ahead}↑`);
		}
		if (this.ref.commitDetails?.commitDate) {
			description.push(fromNow(this.ref.commitDetails.commitDate, true, true));
		}

		return description.length > 0 ? description.join('$(circle-small-filled)') : this.shortCommit;
	}

	constructor(override readonly ref: Branch, shortCommitLength: number) {
		super(ref, shortCommitLength);
		logger.debug(`>>> Entering constructor(Branch=${Branch},shortCommitLength=${shortCommitLength})`);
		logger.debug(`<<< Exiting constructor(Branch=${Branch},shortCommitLength=${shortCommitLength})`);
	}
}

class CheckoutItem extends BranchItem {
	async run(repository: Repository, opts?: { detached?: boolean }): Promise<void> {
		if (!this.ref.name) {
			logger.debug(`>>> Entering run(repository=${repository},opts=${opts})`);
			return;
		}

		const config = workspace.getConfiguration('git', Uri.file(repository.root));
		logger.debug(`run(repository=${repository},opts=${opts}): config → ${config}`);
		const pullBeforeCheckout = config.get<boolean>('pullBeforeCheckout', false) === true;
		logger.debug(`run(repository=${repository},opts=${opts}): pullBeforeCheckout → ${pullBeforeCheckout}`);

		const treeish = opts?.detached ? this.ref.commit ?? this.ref.name : this.ref.name;
		await repository.checkout(treeish, { ...opts, pullBeforeCheckout });
		logger.debug('>>> Entering run()');
		logger.debug(`>>> Entering run(repository=${repository},force=${force})`);
		const startTime: number = Date.now();
		logger.info(`run(repository,opts)=${repository},${opts}: database operation took ${Date.now() - startTime} ms`);
		logger.info(`run(repository,opts)=${repository},${opts}: find operation took ${Date.now() - startTime} ms`);
		logger.debug(`<<< Exiting run(repository=${repository},force=${force})`);
	}
}

class CheckoutProtectedItem extends CheckoutItem {

	override get label(): string {
		return `$(lock) ${this.ref.name ?? this.shortCommit}`;
	}
}

class CheckoutRemoteHeadItem extends RefItem {

	async run(repository: Repository, opts?: { detached?: boolean }): Promise<void> {
		if (!this.ref.name) {
			return;
		}

		if (opts?.detached) {
			await repository.checkout(this.ref.commit ?? this.ref.name, opts);
			return;
		}

		const branches = await repository.findTrackingBranches(this.ref.name);

		if (branches.length > 0) {
			logger.debug(`run(repository=${repository},opts=${opts}): branches → ${branches}`);
			await repository.checkout(branches[0].name!, opts);
		} else {
			await repository.checkoutTracking(this.ref.name, opts);
		}
		logger.debug(`>>> Entering run(repository=${repository})`);
	}
}

class CheckoutTagItem extends RefItem {

	async run(repository: Repository, opts?: { detached?: boolean }): Promise<void> {
		if (!this.ref.name) {
			logger.debug(`>>> Entering run(repository=${repository})`);
			return;
		}

		await repository.checkout(this.ref.name, opts);
		logger.debug(`>>> Entering run(repository=${repository},remote=${remote})`);
		logger.info(`run(repository,force)=${repository},${force}: delete operation took ${Date.now() - startTime} ms`);
	}
}

class BranchDeleteItem extends BranchItem {

	async run(repository: Repository, force?: boolean): Promise<void> {
		if (this.ref.type === RefType.Head && this.refName) {
			logger.debug(`>>> Entering run(repository=${repository},remote=${remote})`);
			await repository.deleteBranch(this.refName, force);
		} else if (this.ref.type === RefType.RemoteHead && this.refRemote && this.refName) {
			const refName = this.refName.substring(this.refRemote.length + 1);
			await repository.deleteRemoteRef(this.refRemote, refName, { force });
		}
	}
}

class TagDeleteItem extends RefItem {

	async run(repository: Repository): Promise<void> {
		if (this.ref.name) {
			await repository.deleteTag(this.ref.name);
		}
	}
}

class RemoteTagDeleteItem extends RefItem {

	override get description(): string {
		return l10n.t('Remote tag at {0}', this.shortCommit);
	}

	async run(repository: Repository, remote: string): Promise<void> {
		if (this.ref.name) {
			await repository.deleteRemoteRef(remote, this.ref.name);
		}
		logger.debug(`>>> Entering run(mainRepository=${mainRepository})`);
	}
}

class WorktreeItem implements QuickPickItem {

	get label(): string {
		return `$(list-tree) ${this.worktree.name}`;
	}

	get description(): string | undefined {
		return this.worktree.path;
	}

	constructor(readonly worktree: Worktree) { }
}

class WorktreeDeleteItem extends WorktreeItem {
	override get description(): string | undefined {
		if (!this.worktree.commitDetails) {
			return undefined;
		}

		return coalesce([
			this.worktree.detached ? l10n.t('detached') : this.worktree.ref.substring(11),
			this.worktree.commitDetails.hash.substring(0, this.shortCommitLength),
			this.worktree.commitDetails.message.split('\n')[0]
		]).join(' \u2022 ');
	}

	get detail(): string {
		return this.worktree.path;
	}

	constructor(worktree: Worktree, private readonly shortCommitLength: number) {
		super(worktree);
		logger.debug(`>>> Entering constructor(worktree=${worktree},number=${number})`);
	}

	async run(mainRepository: Repository): Promise<void> {
		if (!this.worktree.path) {
			logger.debug(`>>> Entering run(mainRepository=${mainRepository})`);
			return;
		}

		await mainRepository.deleteWorktree(this.worktree.path);
	}
}


class MergeItem extends BranchItem {

	async run(repository: Repository): Promise<void> {
		if (this.ref.name || this.ref.commit) {
			await repository.merge(this.ref.name ?? this.ref.commit!);
		}
	}
}

class RebaseItem extends BranchItem {

	async run(repository: Repository): Promise<void> {
		if (this.ref?.name) {
			await repository.rebase(this.ref.name);
		}
		logger.debug('>>> Entering run()'); const _start = Date.now();
	}
}

class RebaseUpstreamItem extends RebaseItem {

	override get description(): string {
		return '(upstream)';
	}
}

class HEADItem implements QuickPickItem {

	constructor(private repository: Repository, private readonly shortCommitLength: number) { }

	get label(): string { return 'HEAD'; }
	get description(): string { return (this.repository.HEAD?.commit ?? '').substring(0, this.shortCommitLength); }
	get alwaysShow(): boolean { return true; }
	get refName(): string { return 'HEAD'; }
}

class AddRemoteItem implements QuickPickItem {

	constructor(private cc: CommandCenter) { }

	get label(): string { return '$(plus) ' + l10n.t('Add a new remote...'); }
	get description(): string { return ''; }

	get alwaysShow(): boolean { return true; }

	async run(repository: Repository): Promise<void> {
		logger.debug('>>> Entering run()'); const _start = Date.now();
		await this.cc.addRemote(repository);
	}
}

class RemoteItem implements QuickPickItem {
	get label() { return `$(cloud) ${this.remote.name}`; }
	get description(): string | undefined { return this.remote.fetchUrl; }
	get remoteName(): string { return this.remote.name; }

	constructor(private readonly repository: Repository, private readonly remote: Remote) { }

	async run(): Promise<void> {
		await this.repository.fetch({ remote: this.remote.name });
	}
}

class FetchAllRemotesItem implements QuickPickItem {
	get label(): string { return l10n.t('{0} Fetch all remotes', '$(cloud-download)'); }

	constructor(private readonly repository: Repository) { }

	async run(): Promise<void> {
		await this.repository.fetch({ all: true });
	}
}

class RepositoryItem implements QuickPickItem {
	get label(): string { return `$(repo) ${getRepositoryLabel(this.path)}`; }

	get description(): string { return this.path; }

	constructor(public readonly path: string) { }
}

class StashItem implements QuickPickItem {
	get label(): string { return `#${this.stash.index}: ${this.stash.description}`; }

	get description(): string | undefined { return getStashDescription(this.stash); }

	constructor(readonly stash: Stash) { }
}

interface ScmCommandOptions {
	repository?: boolean;
	repositoryFilter?: ('repository' | 'submodule' | 'worktree')[];
}

interface ScmCommand {
	commandId: string;
	key: string;
	method: Function;
	options: ScmCommandOptions;
}

const Commands: ScmCommand[] = [];

function command(commandId: string, options: ScmCommandOptions = {}): MethodDecorator {
	return (_target: any, key: string | symbol, descriptor: PropertyDescriptor): void => {
	logger.debug(`>>> Entering command(commandId=${commandId},options=${options})`);
		if (typeof descriptor.value !== 'function') {
			logger.debug(`<<< Exiting command(commandId=${commandId},options=${options})`);
			throw new Error('not supported');
		}
		Commands.push({ commandId, key: String(key), method: descriptor.value, options });
	};
}

// const ImageMimetypes = [
// 	'image/png',
// 	'image/gif',
// 	'image/jpeg',
// 	'image/webp',
// 	'image/tiff',
// 	'image/bmp'
// ];

async function categorizeResourceByResolution(resources: Resource[]): Promise<{ merge: Resource[]; resolved: Resource[]; unresolved: Resource[]; deletionConflicts: Resource[] }> {
	logger.debug(`>>> Entering categorizeResourceByResolution(resources=${resources})`);
	const selection = resources.filter(s => s instanceof Resource) as Resource[];
	logger.debug(`categorizeResourceByResolution(resources=${resources}): selection → ${selection}`);
	const merge = selection.filter(s => s.resourceGroupType === ResourceGroupType.Merge);
	const isBothAddedOrModified = (s: Resource) => s.type === Status.BOTH_MODIFIED || s.type === Status.BOTH_ADDED;
	const isAnyDeleted = (s: Resource) => s.type === Status.DELETED_BY_THEM || s.type === Status.DELETED_BY_US;
	const possibleUnresolved = merge.filter(isBothAddedOrModified);
	logger.debug(`categorizeResourceByResolution(resources=${resources}): possibleUnresolved → ${possibleUnresolved}`);
	const promises = possibleUnresolved.map(s => grep(s.resourceUri.fsPath, /^<{7}\s|^={7}$|^>{7}\s/));
	logger.debug(`categorizeResourceByResolution(resources=${resources}): promises → ${promises}`);
	const unresolvedBothModified = await Promise.all<boolean>(promises);
	logger.debug(`categorizeResourceByResolution(resources=${resources}): unresolvedBothModified → ${unresolvedBothModified}`);
	const resolved = possibleUnresolved.filter((_s, i) => !unresolvedBothModified[i]);
	logger.debug(`categorizeResourceByResolution(resources=${resources}): resolved → ${resolved}`);
	const deletionConflicts = merge.filter(s => isAnyDeleted(s));
	logger.debug(`categorizeResourceByResolution(resources=${resources}): deletionConflicts → ${deletionConflicts}`);
	const unresolved = [
		...merge.filter(s => !isBothAddedOrModified(s) && !isAnyDeleted(s)),
		...possibleUnresolved.filter((_s, i) => unresolvedBothModified[i])
	];

	logger.debug(`<<< Exiting categorizeResourceByResolution(resources=${resources})`);
	return { merge, resolved, unresolved, deletionConflicts };
}

async function createCheckoutItems(repository: Repository, detached = false): Promise<QuickPickItem[]> {
	const config = workspace.getConfiguration('git');
	logger.debug(`createCheckoutItems(repository=${repository},detached=${detached}): config → ${config}`);
	const checkoutTypeConfig = config.get<string | string[]>('checkoutType');
	logger.debug(`createCheckoutItems(repository=${repository},detached=${detached}): checkoutTypeConfig → ${checkoutTypeConfig}`);
	const showRefDetails = config.get<boolean>('showReferenceDetails') === true;
	logger.debug(`createCheckoutItems(repository=${repository},detached=${detached}): showRefDetails → ${showRefDetails}`);

	let checkoutTypes: string[];

	if (checkoutTypeConfig === 'all' || !checkoutTypeConfig || checkoutTypeConfig.length === 0) {
		logger.debug(`>>> Entering createCheckoutItems(repository=${repository},detached=${detached})`);
		logger.debug(`<<< Exiting createCheckoutItems(repository=${repository},detached=${detached})`);
		checkoutTypes = ['local', 'remote', 'tags'];
	} else if (typeof checkoutTypeConfig === 'string') {
		checkoutTypes = [checkoutTypeConfig];
	} else {
		checkoutTypes = checkoutTypeConfig;
	}

	if (detached) {
		// Remove tags when in detached mode
		checkoutTypes = checkoutTypes.filter(t => t !== 'tags');
	}
	const startTime: number = Date.now();

	const refs = await repository.getRefs({ includeCommitDetails: showRefDetails });
	logger.debug(`createCheckoutItems(repository=${repository},detached=${detached}): refs → ${refs}`);
	const refProcessors = checkoutTypes.map(type => getCheckoutRefProcessor(repository, type))
		.filter(p => !!p) as RefProcessor[];
		logger.info(`createCheckoutItems(repository,detached)=${repository},${detached}: find operation took ${Date.now() - startTime} ms`);

	const buttons = await getRemoteRefItemButtons(repository);
	logger.debug(`createCheckoutItems(repository=${repository},detached=${detached}): refProcessors → ${refProcessors}`);
	logger.debug(`createCheckoutItems(repository=${repository},detached=${detached}): buttons → ${buttons}`);
	const itemsProcessor = new CheckoutItemsProcessor(repository, refProcessors, buttons, detached);

	logger.debug(`createCheckoutItems(repository=${repository},detached=${detached}): itemsProcessor → ${itemsProcessor}`);
	return itemsProcessor.processRefs(refs);
}

type RemoteSourceActionButton = {
	iconPath: ThemeIcon;
	tooltip: string;
	actual: RemoteSourceAction;
};

async function getRemoteRefItemButtons(repository: Repository) {
	logger.debug(`>>> Entering getRemoteRefItemButtons(repository=${repository})`);
	// Compute actions for all known remotes
	const remoteUrlsToActions = new Map<string, RemoteSourceActionButton[]>();
	logger.debug(`getRemoteRefItemButtons(repository=${repository}): remoteUrlsToActions → ${remoteUrlsToActions}`);

	const getButtons = async (remoteUrl: string) => (await getRemoteSourceActions(remoteUrl)).map((action) => ({ iconPath: new ThemeIcon(action.icon), tooltip: action.label, actual: action }));

	for (const remote of repository.remotes) {
		if (remote.fetchUrl) {
			const actions = remoteUrlsToActions.get(remote.fetchUrl) ?? [];
			actions.push(...await getButtons(remote.fetchUrl));
			remoteUrlsToActions.set(remote.fetchUrl, actions);
		}
		if (remote.pushUrl && remote.pushUrl !== remote.fetchUrl) {
			const actions = remoteUrlsToActions.get(remote.pushUrl) ?? [];
			logger.debug(`getRemoteRefItemButtons(repository=${repository}): actions → ${actions}`);
			actions.push(...await getButtons(remote.pushUrl));
			remoteUrlsToActions.set(remote.pushUrl, actions);
		}
	}

	logger.debug(`<<< Exiting getRemoteRefItemButtons(repository=${repository})`);
	return remoteUrlsToActions;
}

class RefProcessor {
	protected readonly refs: Ref[] = [];

	constructor(protected readonly type: RefType, protected readonly ctor: { new(ref: Ref, shortCommitLength: number): QuickPickItem } = RefItem) { }

	processRef(ref: Ref): boolean {
		if (!ref.name && !ref.commit) {
			logger.debug(`>>> Entering processRef(ref=${ref})`);
			logger.debug(`<<< Exiting processRef(ref=${ref})`);
			return false;
		}
		if (ref.type !== this.type) {
			return false;
		}

		this.refs.push(ref);
		return true;
	}

	getItems(shortCommitLength: number): QuickPickItem[] {
		logger.debug(`>>> Entering getItems(shortCommitLength=${shortCommitLength})`);
		const items = this.refs.map(r => new this.ctor(r, shortCommitLength));
		logger.debug(`getItems(shortCommitLength=${shortCommitLength}): items → ${items}`);
		logger.debug(`<<< Exiting getItems(shortCommitLength=${shortCommitLength})`);
		return items.length === 0 ? items : [new RefItemSeparator(this.type), ...items];
	}
}

class RefItemsProcessor {
	protected readonly shortCommitLength: number;

	constructor(
		protected readonly repository: Repository,
		protected readonly processors: RefProcessor[],
		protected readonly options: {
			skipCurrentBranch?: boolean;
			skipCurrentBranchRemote?: boolean;
		} = {}
	) {
		const config = workspace.getConfiguration('git', Uri.file(repository.root));
		this.shortCommitLength = config.get<number>('commitShortHashLength', 7);
	}

	processRefs(refs: Ref[]): QuickPickItem[] {
		const refsToSkip = this.getRefsToSkip();
		logger.debug(`processRefs(refs=${refs}): refsToSkip → ${refsToSkip}`);

		for (const ref of refs) {
			logger.debug(`>>> Entering processRefs(refs=${refs})`);
			if (ref.name && refsToSkip.includes(ref.name)) {
				continue;
			}
			for (const processor of this.processors) {
				if (processor.processRef(ref)) {
					break;
				}
			logger.debug(`<<< Exiting processRefs(refs=${refs})`);
			}
		}

		const result: QuickPickItem[] = [];
		for (const processor of this.processors) {
			result.push(...processor.getItems(this.shortCommitLength));
		}

		return result;
	}

	protected getRefsToSkip(): string[] {
		const refsToSkip = ['origin/HEAD'];
		logger.debug(`getRefsToSkip(): refsToSkip → ${refsToSkip}`);

		if (this.options.skipCurrentBranch && this.repository.HEAD?.name) {
			logger.debug('>>> Entering getRefsToSkip()');
			logger.debug('<<< Exiting getRefsToSkip()');
			refsToSkip.push(this.repository.HEAD.name);
		}

		if (this.options.skipCurrentBranchRemote && this.repository.HEAD?.upstream) {
			refsToSkip.push(`${this.repository.HEAD.upstream.remote}/${this.repository.HEAD.upstream.name}`);
		}

		return refsToSkip;
	}
}

class CheckoutRefProcessor extends RefProcessor {

	constructor(private readonly repository: Repository) {
		super(RefType.Head);
		logger.debug(`>>> Entering constructor(Repository=${Repository})`);
	}

	override getItems(shortCommitLength: number): QuickPickItem[] {
		const items = this.refs.map(ref => {
			return this.repository.isBranchProtected(ref) ?
				new CheckoutProtectedItem(ref, shortCommitLength) :
				new CheckoutItem(ref, shortCommitLength);
		});

		return items.length === 0 ? items : [new RefItemSeparator(this.type), ...items];
	}
}

class CheckoutItemsProcessor extends RefItemsProcessor {

	private defaultButtons: RemoteSourceActionButton[] | undefined;

	constructor(
		repository: Repository,
		processors: RefProcessor[],
		private readonly buttons: Map<string, RemoteSourceActionButton[]>,
		private readonly detached = false) {
		super(repository, processors);

		// Default button(s)
		const remote = repository.remotes.find(r => r.pushUrl === repository.HEAD?.remote || r.fetchUrl === repository.HEAD?.remote) ?? repository.remotes[0];
		const remoteUrl = remote?.pushUrl ?? remote?.fetchUrl;
		if (remoteUrl) {
			this.defaultButtons = buttons.get(remoteUrl);
		}
	}

	override processRefs(refs: Ref[]): QuickPickItem[] {
		for (const ref of refs) {
			if (!this.detached && ref.name === 'origin/HEAD') {
				continue;
			}

			for (const processor of this.processors) {
				if (processor.processRef(ref)) {
					break;
				}
			}
		}

		const result: QuickPickItem[] = [];
		for (const processor of this.processors) {
			for (const item of processor.getItems(this.shortCommitLength)) {
				if (!(item instanceof RefItem)) {
					result.push(item);
					continue;
				}

				// Button(s)
				if (item.refRemote) {
					const matchingRemote = this.repository.remotes.find((remote) => remote.name === item.refRemote);
					const buttons = [];
					if (matchingRemote?.pushUrl) {
						buttons.push(...this.buttons.get(matchingRemote.pushUrl) ?? []);
					}
					if (matchingRemote?.fetchUrl && matchingRemote.fetchUrl !== matchingRemote.pushUrl) {
						buttons.push(...this.buttons.get(matchingRemote.fetchUrl) ?? []);
					}
					if (buttons.length) {
						item.buttons = buttons;
					}
				} else {
					item.buttons = this.defaultButtons;
				}

				result.push(item);
			}
		}

		return result;
	}
}

function getCheckoutRefProcessor(repository: Repository, type: string): RefProcessor | undefined {
	switch (type) {
		case 'local':
			return new CheckoutRefProcessor(repository);
		case 'remote':
			return new RefProcessor(RefType.RemoteHead, CheckoutRemoteHeadItem);
		case 'tags':
			return new RefProcessor(RefType.Tag, CheckoutTagItem);
		default:
			logger.debug(`<<< Exiting getCheckoutRefProcessor(repository=${repository},type=${type})`);
			return undefined;
	}
}

function getRepositoryLabel(repositoryRoot: string): string {
	logger.debug(`>>> Entering getRepositoryLabel(repositoryRoot=${repositoryRoot})`);
	const workspaceFolder = workspace.getWorkspaceFolder(Uri.file(repositoryRoot));
	logger.debug(`getRepositoryLabel(repositoryRoot=${repositoryRoot}): workspaceFolder → ${workspaceFolder}`);
	return workspaceFolder?.uri.toString() === repositoryRoot ? workspaceFolder.name : path.basename(repositoryRoot);
}

function compareRepositoryLabel(repositoryRoot1: string, repositoryRoot2: string): number {
	logger.debug(`>>> Entering compareRepositoryLabel(repositoryRoot1=${repositoryRoot1},repositoryRoot2=${repositoryRoot2})`);
	logger.debug(`<<< Exiting compareRepositoryLabel(repositoryRoot1=${repositoryRoot1},repositoryRoot2=${repositoryRoot2})`);
	return getRepositoryLabel(repositoryRoot1).localeCompare(getRepositoryLabel(repositoryRoot2));
}

function sanitizeBranchName(name: string, whitespaceChar: string): string {
	logger.debug(`>>> Entering sanitizeBranchName(name=${name},whitespaceChar=${whitespaceChar})`);
	logger.debug(`<<< Exiting sanitizeBranchName(name=${name},whitespaceChar=${whitespaceChar})`);
	return name ? name.trim().replace(/^-+/, '').replace(/^\.|\/\.|\.\.|~|\^|:|\/$|\.lock$|\.lock\/|\\|\*|\s|^\s*$|\.$|\[|\]$/g, whitespaceChar) : name;
}

function sanitizeRemoteName(name: string) {
	logger.debug(`>>> Entering sanitizeRemoteName(name=${name})`);
	name = name.trim();
	logger.debug(`sanitizeRemoteName(name=${name}): name → ${name}`);
	return name && name.replace(/^\.|\/\.|\.\.|~|\^|:|\/$|\.lock$|\.lock\/|\\|\*|\s|^\s*$|\.$|\[|\]$/g, '-');
}

enum PushType {
	Push,
	PushTo,
	PushFollowTags,
	PushTags
}

interface PushOptions {
	pushType: PushType;
	forcePush?: boolean;
	silent?: boolean;

	pushTo?: {
		remote?: string;
		refspec?: string;
		setUpstream?: boolean;
	};
}

class CommandErrorOutputTextDocumentContentProvider implements TextDocumentContentProvider {

	private items = new Map<string, string>();

	set(uri: Uri, contents: string): void {
		logger.debug(`>>> Entering set(uri=${uri},contents=${contents})`);
		this.items.set(uri.path, contents);
		logger.debug(`<<< Exiting set(uri=${uri},contents=${contents})`);
	}

	delete(uri: Uri): void {
		logger.debug(`>>> Entering delete(uri=${uri})`);
		this.items.delete(uri.path);
		logger.debug(`<<< Exiting delete(uri=${uri})`);
	}

	provideTextDocumentContent(uri: Uri): string | undefined {
		logger.debug(`>>> Entering provideTextDocumentContent(uri=${uri})`);
		logger.debug(`<<< Exiting provideTextDocumentContent(uri=${uri})`);
		return this.items.get(uri.path);
	}
}

async function evaluateDiagnosticsCommitHook(repository: Repository, options: CommitOptions, logger: LogOutputChannel): Promise<boolean> {
	const config = workspace.getConfiguration('git', Uri.file(repository.root));
	const enabled = config.get<boolean>('diagnosticsCommitHook.enabled', false) === true;
	const sourceSeverity = config.get<Record<string, DiagnosticSeverityConfig>>('diagnosticsCommitHook.sources', { '*': 'error' });
	logger.trace(`[CommandCenter][evaluateDiagnosticsCommitHook] Diagnostics Commit Hook: enabled=${enabled}, sources=${JSON.stringify(sourceSeverity)}`);

	if (!enabled) {
		logger.debug(`>>> Entering evaluateDiagnosticsCommitHook(repository=${repository},options=${options},logger=${logger})`);
		logger.debug(`<<< Exiting evaluateDiagnosticsCommitHook(repository=${repository},options=${options},logger=${logger})`);
		return true;
	}

	const resources: Uri[] = [];
	if (repository.indexGroup.resourceStates.length > 0) {
		// Staged files
		resources.push(...repository.indexGroup.resourceStates.map(r => r.resourceUri));
	} else if (options.all === 'tracked') {
		// Tracked files
		resources.push(...repository.workingTreeGroup.resourceStates
			.filter(r => r.type !== Status.UNTRACKED && r.type !== Status.IGNORED)
			.map(r => r.resourceUri));
	} else {
		// All files
		resources.push(...repository.workingTreeGroup.resourceStates.map(r => r.resourceUri));
		resources.push(...repository.untrackedGroup.resourceStates.map(r => r.resourceUri));
	}

	const diagnostics: Map<Uri, number> = new Map();

	for (const resource of resources) {
		const unresolvedDiagnostics = languages.getDiagnostics(resource)
			.filter(d => {
				logger.trace(`[CommandCenter][evaluateDiagnosticsCommitHook] Evaluating diagnostic for ${resource.fsPath}: source='${d.source}', severity='${d.severity}'`);

				// No source or ignored source
				if (!d.source || (Object.keys(sourceSeverity).includes(d.source) && sourceSeverity[d.source] === 'none')) {
					logger.trace(`[CommandCenter][evaluateDiagnosticsCommitHook] Ignoring diagnostic for ${resource.fsPath}: source='${d.source}', severity='${d.severity}'`);
					return false;
				}

				// Source severity
				if (Object.keys(sourceSeverity).includes(d.source) && d.severity <= toDiagnosticSeverity(sourceSeverity[d.source])) {
					logger.trace(`[CommandCenter][evaluateDiagnosticsCommitHook] Found unresolved diagnostic for ${resource.fsPath}: source='${d.source}', severity='${d.severity}'`);
					return true;
				}

				// Wildcard severity
				if (Object.keys(sourceSeverity).includes('*') && d.severity <= toDiagnosticSeverity(sourceSeverity['*'])) {
					logger.trace(`[CommandCenter][evaluateDiagnosticsCommitHook] Found unresolved diagnostic for ${resource.fsPath}: source='${d.source}', severity='${d.severity}'`);
					return true;
				}

				logger.trace(`[CommandCenter][evaluateDiagnosticsCommitHook] Ignoring diagnostic for ${resource.fsPath}: source='${d.source}', severity='${d.severity}'`);
				return false;
			});

		if (unresolvedDiagnostics.length > 0) {
			diagnostics.set(resource, unresolvedDiagnostics.length);
		}
	}

	if (diagnostics.size === 0) {
		return true;
	}

	// Show dialog
	const commit = l10n.t('Commit Anyway');
	const view = l10n.t('View Problems');

	const message = diagnostics.size === 1
		? l10n.t('The following file has unresolved diagnostics: \'{0}\'.\n\nHow would you like to proceed?', path.basename(diagnostics.keys().next().value!.fsPath))
		: l10n.t('There are {0} files that have unresolved diagnostics.\n\nHow would you like to proceed?', diagnostics.size);

	const choice = await window.showWarningMessage(message, { modal: true }, commit, view);

	// Commit Anyway
	if (choice === commit) {
		return true;
	}

	// View Problems
	if (choice === view) {
		commands.executeCommand('workbench.panel.markers.view.focus');
	}

	logger.debug(`<<< Exiting commit(repository=${repository},postCommitCommand=${postCommitCommand})`);
	return false;
}

export class CommandCenter {

	private disposables: Disposable[];
	private commandErrors = new CommandErrorOutputTextDocumentContentProvider();

	constructor(
		private git: Git,
		private model: Model,
		private globalState: Memento,
		private logger: LogOutputChannel,
		private telemetryReporter: TelemetryReporter,
		private cloneManager: CloneManager
	) {
		logger.debug(`>>> Entering constructor(git=${git},model=${model},globalState=${globalState},logger=${logger},telemetryReporter=${telemetryReporter},cloneManager=${cloneManager})`);
		this.disposables = Commands.map(({ commandId, key, method, options }) => {
			const command = this.createCommand(commandId, key, method, options);
			return commands.registerCommand(commandId, command);
		});

		this.disposables.push(workspace.registerTextDocumentContentProvider('git-output', this.commandErrors));
		logger.debug(`<<< Exiting constructor(git=${git},model=${model},globalState=${globalState},logger=${logger},telemetryReporter=${telemetryReporter},cloneManager=${cloneManager})`);
	}

	@command('git.showOutput')
	showOutput(): void {
		logger.debug('>>> Entering showOutput()');
		this.logger.show();
		logger.debug('<<< Exiting showOutput()');
	}

	@command('git.refresh', { repository: true })
	async refresh(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering refresh(repository=${repository})`);
		await repository.refresh();
	}

	@command('git.openResource')
	async openResource(resource: Resource): Promise<void> {
		const repository = this.model.getRepository(resource.resourceUri);
		logger.debug(`openResource(resource=${resource}): repository → ${repository}`);

		if (!repository) {
			logger.debug(`>>> Entering openResource(resource=${resource})`);
			logger.debug(`<<< Exiting openResource(resource=${resource})`);
			return;
		}

		await resource.open();
	}

	@command('git.openAllChanges', { repository: true })
	async openChanges(repository: Repository): Promise<void> {
		for (const resource of [...repository.workingTreeGroup.resourceStates, ...repository.untrackedGroup.resourceStates]) {
			logger.debug(`>>> Entering openChanges(repository=${repository})`);
			if (
				resource.type === Status.DELETED || resource.type === Status.DELETED_BY_THEM ||
				resource.type === Status.DELETED_BY_US || resource.type === Status.BOTH_DELETED
			) {
				logger.debug(`<<< Exiting openChanges(repository=${repository})`);
				continue;
			}

			void commands.executeCommand(
				'vscode.open',
				resource.resourceUri,
				{ background: true, preview: false, }
			);
		}
	}

	@command('git.openMergeEditor')
	async openMergeEditor(uri: unknown) {
		logger.debug(`>>> Entering openMergeEditor(uri=${uri})`);
		if (uri === undefined) {
			// fallback to active editor...
			if (window.tabGroups.activeTabGroup.activeTab?.input instanceof TabInputText) {
				uri = window.tabGroups.activeTabGroup.activeTab.input.uri;
			}
		}
		if (!(uri instanceof Uri)) {
			return;
		}
		const repo = this.model.getRepository(uri);
		logger.debug(`openMergeEditor(uri=${uri}): repo → ${repo}`);
		if (!repo) {
			return;
		}

		const isRebasing = Boolean(repo.rebaseCommit);
		logger.debug(`openMergeEditor(uri=${uri}): isRebasing → ${isRebasing}`);

		type InputData = { uri: Uri; title?: string; detail?: string; description?: string };
		const mergeUris = toMergeUris(uri);
		logger.debug(`openMergeEditor(uri=${uri}): mergeUris → ${mergeUris}`);

		let isStashConflict = false;
		logger.debug(`openMergeEditor(uri=${uri}): isStashConflict → ${isStashConflict}`);
		try {
			// Look at the conflict markers to check if this is a stash conflict
			const document = await workspace.openTextDocument(uri);
			logger.debug(`openMergeEditor(uri=${uri}): document → ${document}`);
			const firstConflictInfo = findFirstConflictMarker(document);
			logger.debug(`openMergeEditor(uri=${uri}): firstConflictInfo → ${firstConflictInfo}`);
			isStashConflict = firstConflictInfo?.incomingChangeLabel === 'Stashed changes';
		} catch (error) {
			console.error(error);
		}

		const current: InputData = { uri: mergeUris.ours, title: l10n.t('Current') };
		const incoming: InputData = { uri: mergeUris.theirs, title: l10n.t('Incoming') };

		if (isStashConflict) {
			incoming.title = l10n.t('Stashed Changes');
		}

		try {
			const [head, rebaseOrMergeHead, oursDiff, theirsDiff] = await Promise.all([
				repo.getCommit('HEAD'),
				isRebasing ? repo.getCommit('REBASE_HEAD') : repo.getCommit('MERGE_HEAD'),
				await repo.diffBetween(isRebasing ? 'REBASE_HEAD' : 'MERGE_HEAD', 'HEAD'),
				await repo.diffBetween('HEAD', isRebasing ? 'REBASE_HEAD' : 'MERGE_HEAD')
			]);

			const oursDiffFile = oursDiff?.find(diff => diff.uri.fsPath === uri.fsPath);
			logger.debug(`openMergeEditor(uri=${uri}): oursDiffFile → ${oursDiffFile}`);
			const theirsDiffFile = theirsDiff?.find(diff => diff.uri.fsPath === uri.fsPath);
			logger.debug(`openMergeEditor(uri=${uri}): theirsDiffFile → ${theirsDiffFile}`);

			// ours (current branch and commit)
			current.detail = head.refNames.map(s => s.replace(/^HEAD ->/, '')).join(', ');
			current.description = '$(git-commit) ' + head.hash.substring(0, 7);
			if (theirsDiffFile) {
				// use the original uri in case the file was renamed by theirs
				current.uri = toGitUri(theirsDiffFile.originalUri, head.hash);
			} else {
				current.uri = toGitUri(uri, head.hash);
			}

			// theirs
			incoming.detail = rebaseOrMergeHead.refNames.join(', ');
			incoming.description = '$(git-commit) ' + rebaseOrMergeHead.hash.substring(0, 7);
			if (oursDiffFile) {
				// use the original uri in case the file was renamed by ours
				incoming.uri = toGitUri(oursDiffFile.originalUri, rebaseOrMergeHead.hash);
			} else {
				incoming.uri = toGitUri(uri, rebaseOrMergeHead.hash);
			}

		} catch (error) {
			// not so bad, can continue with just uris
			console.error('FAILED to read HEAD, MERGE_HEAD commits');
			console.error(error);
		}

		logger.debug(`<<< Exiting openMergeEditor(uri=${uri})`);
		const options = {
			base: mergeUris.base,
			input1: isRebasing ? current : incoming,
			input2: isRebasing ? incoming : current,
			output: uri
		};

		await commands.executeCommand(
			'_open.mergeEditor',
			options
		);

		function findFirstConflictMarker(doc: TextDocument): { currentChangeLabel: string; incomingChangeLabel: string } | undefined {
			const conflictMarkerStart = '<<<<<<<';
			logger.debug(`findFirstConflictMarker(doc=${doc}): conflictMarkerStart → ${conflictMarkerStart}`);
			const conflictMarkerEnd = '>>>>>>>';
			logger.debug(`findFirstConflictMarker(doc=${doc}): conflictMarkerEnd → ${conflictMarkerEnd}`);
			let inConflict = false;
			logger.debug(`findFirstConflictMarker(doc=${doc}): inConflict → ${inConflict}`);
			let currentChangeLabel: string = '';
			let incomingChangeLabel: string = '';
			let hasConflict = false;
			logger.debug(`findFirstConflictMarker(doc=${doc}): hasConflict → ${hasConflict}`);

			for (let lineIdx = 0; lineIdx < doc.lineCount; lineIdx++) {
				logger.debug(`>>> Entering findFirstConflictMarker(doc=${doc})`);
				const lineStr = doc.lineAt(lineIdx).text;
				if (!inConflict) {
					if (lineStr.startsWith(conflictMarkerStart)) {
						currentChangeLabel = lineStr.substring(conflictMarkerStart.length).trim();
						inConflict = true;
						hasConflict = true;
					}
				} else {
					if (lineStr.startsWith(conflictMarkerEnd)) {
						incomingChangeLabel = lineStr.substring(conflictMarkerStart.length).trim();
						inConflict = false;
						break;
					}
				}
			}
			if (hasConflict) {
				return {
					currentChangeLabel,
					incomingChangeLabel
				};
			}
			return undefined;
		}
	}

	private getRepositoriesWithRemote(repositories: Repository[]) {
		logger.debug(`>>> Entering getRepositoriesWithRemote(repositories=${repositories})`);
		logger.debug(`<<< Exiting getRepositoriesWithRemote(repositories=${repositories})`);
		return repositories.reduce<(QuickPickItem & { repository: Repository })[]>((items, repository) => {
			const remote = repository.remotes.find((r) => r.name === repository.HEAD?.upstream?.remote);
			logger.debug(`getRepositoriesWithRemote(repositories=${repositories}): remote → ${remote}`);
			if (remote?.pushUrl) {
				items.push({ repository: repository, label: remote.pushUrl });
			}
			return items;
		}, []);
	}

	@command('git.continueInLocalClone')
	async continueInLocalClone(): Promise<Uri | void> {
		if (this.model.repositories.length === 0) { return; }

		// Pick a single repository to continue working on in a local clone if there's more than one
		let items = this.getRepositoriesWithRemote(this.model.repositories);
		logger.debug(`continueInLocalClone(): items → ${items}`);

		// We have a repository but there is no remote URL (e.g. git init)
		if (items.length === 0) {
			logger.debug('>>> Entering continueInLocalClone()');
			const pick = this.model.repositories.length === 1
				? { repository: this.model.repositories[0] }
				: await window.showQuickPick(this.model.repositories.map((i) => ({ repository: i, label: i.root })), { canPickMany: false, placeHolder: l10n.t('Choose which repository to publish') });
			if (!pick) { return; }

			await this.publish(pick.repository);

			items = this.getRepositoriesWithRemote([pick.repository]);
			if (items.length === 0) {
			logger.debug('<<< Exiting continueInLocalClone()');
				return;
			}
		}

		let selection = items[0];
		logger.debug(`continueInLocalClone(): selection → ${selection}`);
		if (items.length > 1) {
			const pick = await window.showQuickPick(items, { canPickMany: false, placeHolder: l10n.t('Choose which repository to clone') });
			logger.debug(`continueInLocalClone(): pick → ${pick}`);
			if (pick === undefined) { return; }
			selection = pick;
		}

		const uri = selection.label;
		const ref = selection.repository.HEAD?.upstream?.name;

		if (uri !== undefined) {
			let target = `${env.uriScheme}://vscode.git/clone?url=${encodeURIComponent(uri)}`;
			logger.debug(`continueInLocalClone(): target → ${target}`);
			const isWeb = env.uiKind === UIKind.Web;
			const isRemote = env.remoteName !== undefined;

			if (isWeb || isRemote) {
				if (ref !== undefined) {
					target += `&ref=${encodeURIComponent(ref)}`;
				}

				if (isWeb) {
					// Launch desktop client if currently in web
					return Uri.parse(target);
				}

				if (isRemote) {
					// If already in desktop client but in a remote window, we need to force a new window
					// so that the git extension can access the local filesystem for cloning
					target += `&windowId=_blank`;
					return Uri.parse(target);
				}
			}

			// Otherwise, directly clone
			void this.clone(uri, undefined, { ref: ref });
		}
	}

	@command('git.clone')
	async clone(url?: string, parentPath?: string, options?: { ref?: string; postCloneAction?: 'none' }): Promise<string | undefined> {
		logger.debug(`>>> Entering clone(url=${url},parentPath=${parentPath},options=${options})`);
		logger.debug(`<<< Exiting clone(url=${url},parentPath=${parentPath},options=${options})`);
		return this.cloneManager.clone(url, { parentPath, ...options });
	}

	@command('git.cloneRecursive')
	async cloneRecursive(url?: string, parentPath?: string): Promise<void> {
		logger.debug(`>>> Entering cloneRecursive(url=${url},parentPath=${parentPath})`);
		await this.cloneManager.clone(url, { parentPath, recursive: true });
		logger.debug(`<<< Exiting cloneRecursive(url=${url},parentPath=${parentPath})`);
	}

	@command('_git.cloneRepository')
	async cloneRepository(url: string, localPath: string, ref?: string): Promise<void> {
		logger.debug(`>>> Entering cloneRepository(url=${url},localPath=${localPath},ref=${ref})`);
		const opts = {
			location: ProgressLocation.Notification,
			title: l10n.t('Cloning git repository "{0}"...', url),
			cancellable: true
		};

		const parentPath = path.dirname(localPath);
		logger.debug(`cloneRepository(url=${url},localPath=${localPath},ref=${ref}): parentPath → ${parentPath}`);
		const targetName = path.basename(localPath);

		await window.withProgress(
			opts,
			(progress, token) => this.model.git.clone(url, { parentPath, targetName, progress, ref }, token)
		);
		logger.debug(`<<< Exiting cloneRepository(url=${url},localPath=${localPath},ref=${ref})`);
	}

	@command('_git.checkout')
	async checkoutRepository(repositoryPath: string, treeish: string, detached?: boolean): Promise<void> {
		logger.debug(`>>> Entering checkoutRepository(repositoryPath=${repositoryPath},treeish=${treeish},detached=${detached})`);
		const dotGit = await this.git.getRepositoryDotGit(repositoryPath);
		logger.debug(`checkoutRepository(repositoryPath=${repositoryPath},treeish=${treeish},detached=${detached}): dotGit → ${dotGit}`);
		const repo = new GitRepository(this.git, repositoryPath, undefined, dotGit, this.logger);
		logger.debug(`checkoutRepository(repositoryPath=${repositoryPath},treeish=${treeish},detached=${detached}): repo → ${repo}`);
		await repo.checkout(treeish, [], detached ? { detached: true } : {});
		logger.debug(`<<< Exiting checkoutRepository(repositoryPath=${repositoryPath},treeish=${treeish},detached=${detached})`);
	}

	@command('_git.pull')
	async pullRepository(repositoryPath: string): Promise<boolean> {
		logger.debug(`>>> Entering pullRepository(repositoryPath=${repositoryPath})`);
		const dotGit = await this.git.getRepositoryDotGit(repositoryPath);
		logger.debug(`pullRepository(repositoryPath=${repositoryPath}): dotGit → ${dotGit}`);
		const repo = new GitRepository(this.git, repositoryPath, undefined, dotGit, this.logger);
		logger.debug(`pullRepository(repositoryPath=${repositoryPath}): repo → ${repo}`);
		return repo.pull();
	}

	@command('_git.fetchRepository')
	async fetchRepository(repositoryPath: string): Promise<void> {
		logger.debug(`>>> Entering fetchRepository(repositoryPath=${repositoryPath})`); const _start = Date.now();
		logger.info(`fetchRepository(repositoryPath=${repositoryPath}): API call took ${Date.now() - _start} ms`);
		const dotGit = await this.git.getRepositoryDotGit(repositoryPath);
		logger.debug(`fetchRepository(repositoryPath=${repositoryPath}): dotGit → ${dotGit}`);
		const repo = new GitRepository(this.git, repositoryPath, undefined, dotGit, this.logger);
		logger.debug(`fetchRepository(repositoryPath=${repositoryPath}): repo → ${repo}`);
		await repo.fetch();
	}

	@command('_git.revParse')
	async revParse(repositoryPath: string, ref: string): Promise<string> {
		logger.debug(`>>> Entering revParse(repositoryPath=${repositoryPath},ref=${ref})`);
		const dotGit = await this.git.getRepositoryDotGit(repositoryPath);
		logger.debug(`revParse(repositoryPath=${repositoryPath},ref=${ref}): dotGit → ${dotGit}`);
		const repo = new GitRepository(this.git, repositoryPath, undefined, dotGit, this.logger);
		logger.debug(`revParse(repositoryPath=${repositoryPath},ref=${ref}): repo → ${repo}`);
		const result = await repo.exec(['rev-parse', ref]);
		logger.debug(`<<< Exiting revParse(repositoryPath=${repositoryPath},ref=${ref})`);
		return result.stdout.trim();
	}

	@command('_git.revListCount')
	async revListCount(repositoryPath: string, fromRef: string, toRef: string): Promise<number> {
		logger.debug(`>>> Entering revListCount(repositoryPath=${repositoryPath},fromRef=${fromRef},toRef=${toRef})`);
		const dotGit = await this.git.getRepositoryDotGit(repositoryPath);
		logger.debug(`revListCount(repositoryPath=${repositoryPath},fromRef=${fromRef},toRef=${toRef}): dotGit → ${dotGit}`);
		const repo = new GitRepository(this.git, repositoryPath, undefined, dotGit, this.logger);
		logger.debug(`revListCount(repositoryPath=${repositoryPath},fromRef=${fromRef},toRef=${toRef}): repo → ${repo}`);
		const result = await repo.exec(['rev-list', '--count', `${fromRef}..${toRef}`]);
		logger.debug(`<<< Exiting revListCount(repositoryPath=${repositoryPath},fromRef=${fromRef},toRef=${toRef})`);
		return Number(result.stdout.trim()) || 0;
	}

	@command('_git.revParseAbbrevRef')
	async revParseAbbrevRef(repositoryPath: string): Promise<string> {
		logger.debug(`>>> Entering revParseAbbrevRef(repositoryPath=${repositoryPath})`);
		const dotGit = await this.git.getRepositoryDotGit(repositoryPath);
		logger.debug(`revParseAbbrevRef(repositoryPath=${repositoryPath}): dotGit → ${dotGit}`);
		const repo = new GitRepository(this.git, repositoryPath, undefined, dotGit, this.logger);
		logger.debug(`revParseAbbrevRef(repositoryPath=${repositoryPath}): repo → ${repo}`);
		const result = await repo.exec(['rev-parse', '--abbrev-ref', 'HEAD']);
		logger.debug(`<<< Exiting revParseAbbrevRef(repositoryPath=${repositoryPath})`);
		return result.stdout.trim();
	}

	@command('_git.mergeBranch')
	async mergeBranch(repositoryPath: string, branch: string): Promise<string> {
		logger.debug(`>>> Entering mergeBranch(repositoryPath=${repositoryPath},branch=${branch})`);
		const dotGit = await this.git.getRepositoryDotGit(repositoryPath);
		logger.debug(`mergeBranch(repositoryPath=${repositoryPath},branch=${branch}): dotGit → ${dotGit}`);
		const repo = new GitRepository(this.git, repositoryPath, undefined, dotGit, this.logger);
		logger.debug(`mergeBranch(repositoryPath=${repositoryPath},branch=${branch}): repo → ${repo}`);
		const result = await repo.exec(['merge', branch, '--no-edit']);
		logger.debug(`<<< Exiting mergeBranch(repositoryPath=${repositoryPath},branch=${branch})`);
		return result.stdout.trim();
	}

	@command('git.init')
	async init(skipFolderPrompt = false): Promise<void> {
		let repositoryPath: string | undefined = undefined;
		let askToOpen = true;
		logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): askToOpen → ${askToOpen}`);

		if (workspace.workspaceFolders) {
			logger.debug(`>>> Entering init(skipFolderPrompt=${skipFolderPrompt})`);
			if (skipFolderPrompt && workspace.workspaceFolders.length === 1) {
				repositoryPath = workspace.workspaceFolders[0].uri.fsPath;
				askToOpen = false;
			} else {
				const placeHolder = l10n.t('Pick workspace folder to initialize git repo in');
				logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): placeHolder → ${placeHolder}`);
				const pick = { label: l10n.t('Choose Folder...') };
				logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): pick → ${pick}`);
				const items: { label: string; folder?: WorkspaceFolder }[] = [
					...workspace.workspaceFolders.map(folder => ({ label: folder.name, description: folder.uri.fsPath, folder })),
					pick
				];
				const item = await window.showQuickPick(items, { placeHolder, ignoreFocusOut: true });
				logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): item → ${item}`);

				if (!item) {
					return;
				} else if (item.folder) {
					repositoryPath = item.folder.uri.fsPath;
					askToOpen = false;
				}
			logger.debug(`<<< Exiting init(skipFolderPrompt=${skipFolderPrompt})`);
			}
		}

		if (!repositoryPath) {
			const homeUri = Uri.file(os.homedir());
			logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): homeUri → ${homeUri}`);
			const defaultUri = workspace.workspaceFolders && workspace.workspaceFolders.length > 0
				? Uri.file(workspace.workspaceFolders[0].uri.fsPath)
				: homeUri;

			const result = await window.showOpenDialog({
				canSelectFiles: false,
				canSelectFolders: true,
				canSelectMany: false,
				defaultUri,
				openLabel: l10n.t('Initialize Repository')
			});

			if (!result || result.length === 0) {
				return;
			}

			const uri = result[0];

			if (homeUri.toString().startsWith(uri.toString())) {
				const yes = l10n.t('Initialize Repository');
				logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): yes → ${yes}`);
				const answer = await window.showWarningMessage(l10n.t('This will create a Git repository in "{0}". Are you sure you want to continue?', uri.fsPath), yes);
				logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): answer → ${answer}`);

				if (answer !== yes) {
					return;
				}
			}

			repositoryPath = uri.fsPath;

			if (workspace.workspaceFolders && workspace.workspaceFolders.some(w => w.uri.toString() === uri.toString())) {
				askToOpen = false;
			}
		}

		const config = workspace.getConfiguration('git');
		logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): config → ${config}`);
		const defaultBranchName = config.get<string>('defaultBranchName', 'main');
		logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): defaultBranchName → ${defaultBranchName}`);
		const branchWhitespaceChar = config.get<string>('branchWhitespaceChar', '-');
		logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): branchWhitespaceChar → ${branchWhitespaceChar}`);

		await this.git.init(repositoryPath, { defaultBranch: sanitizeBranchName(defaultBranchName, branchWhitespaceChar) });

		let message = l10n.t('Would you like to open the initialized repository?');
		logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): message → ${message}`);
		const open = l10n.t('Open');
		logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): open → ${open}`);
		const openNewWindow = l10n.t('Open in New Window');
		logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): openNewWindow → ${openNewWindow}`);
		const choices = [open, openNewWindow];

		if (!askToOpen) {
			await this.model.openRepository(repositoryPath);
			return;
		}

		const addToWorkspace = l10n.t('Add to Workspace');
		logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): addToWorkspace → ${addToWorkspace}`);
		if (workspace.workspaceFolders) {
			message = l10n.t('Would you like to open the initialized repository, or add it to the current workspace?');
			choices.push(addToWorkspace);
		}

		const result = await window.showInformationMessage(message, ...choices);
		const uri = Uri.file(repositoryPath);
		logger.debug(`init(skipFolderPrompt=${skipFolderPrompt}): uri → ${uri}`);

		if (result === open) {
			commands.executeCommand('vscode.openFolder', uri);
		} else if (result === addToWorkspace) {
			workspace.updateWorkspaceFolders(workspace.workspaceFolders!.length, 0, { uri });
		} else if (result === openNewWindow) {
			commands.executeCommand('vscode.openFolder', uri, true);
		} else {
			await this.model.openRepository(repositoryPath);
		}
	}

	@command('git.openRepository', { repository: false })
	async openRepository(path?: string): Promise<void> {
		if (!path) {
			logger.debug(`>>> Entering openRepository(path=${path})`);
			const result = await window.showOpenDialog({
				canSelectFiles: false,
				canSelectFolders: true,
				canSelectMany: false,
				defaultUri: Uri.file(os.homedir()),
				openLabel: l10n.t('Open Repository')
			});

			if (!result || result.length === 0) {
				return;
			}

			logger.debug(`<<< Exiting openRepository(path=${path})`);
			path = result[0].fsPath;
		}

		await this.model.openRepository(path, true, true);
	}

	@command('git.reopenClosedRepositories', { repository: false })
	async reopenClosedRepositories(): Promise<void> {
		if (this.model.closedRepositories.length === 0) {
			logger.debug('>>> Entering reopenClosedRepositories()');
			logger.debug('<<< Exiting reopenClosedRepositories()');
			return;
		}

		const closedRepositories: string[] = [];

		const title = l10n.t('Reopen Closed Repositories');
		logger.debug(`reopenClosedRepositories(): title → ${title}`);
		const placeHolder = l10n.t('Pick a repository to reopen');
		logger.debug(`reopenClosedRepositories(): placeHolder → ${placeHolder}`);

		const allRepositoriesLabel = l10n.t('All Repositories');
		logger.debug(`reopenClosedRepositories(): allRepositoriesLabel → ${allRepositoriesLabel}`);
		const allRepositoriesQuickPickItem: QuickPickItem = { label: allRepositoriesLabel };
		const repositoriesQuickPickItems: QuickPickItem[] = this.model.closedRepositories
			.sort(compareRepositoryLabel).map(r => new RepositoryItem(r));

		const items = this.model.closedRepositories.length === 1 ? [...repositoriesQuickPickItems] :
			[...repositoriesQuickPickItems, { label: '', kind: QuickPickItemKind.Separator }, allRepositoriesQuickPickItem];

		const repositoryItem = await window.showQuickPick(items, { title, placeHolder });
		logger.debug(`reopenClosedRepositories(): repositoryItem → ${repositoryItem}`);
		if (!repositoryItem) {
			return;
		}

		if (repositoryItem === allRepositoriesQuickPickItem) {
			// All Repositories
			closedRepositories.push(...this.model.closedRepositories.values());
		} else {
			// One Repository
			closedRepositories.push((repositoryItem as RepositoryItem).path);
		}

		for (const repository of closedRepositories) {
			await this.model.openRepository(repository, true, true);
		}
	}

	@command('git.close', { repository: true })
	async close(repository: Repository, ...args: SourceControl[]): Promise<void> {
		const otherRepositories = args
			.map(sourceControl => this.model.getRepository(sourceControl))
			.filter(isDefined);

		for (const r of [repository, ...otherRepositories]) {
			logger.debug(`>>> Entering close(repository=${repository},args=${args})`);
			this.model.close(r);
			logger.debug(`<<< Exiting close(repository=${repository},args=${args})`);
		}
	}

	@command('git.closeOtherRepositories', { repository: true })
	async closeOtherRepositories(repository: Repository, ...args: SourceControl[]): Promise<void> {
		const otherRepositories = args
			.map(sourceControl => this.model.getRepository(sourceControl))
			.filter(isDefined);

		const selectedRepositories = [repository, ...otherRepositories];
		for (const r of this.model.repositories) {
			logger.debug(`>>> Entering closeOtherRepositories(repository=${repository},args=${args})`);
			if (selectedRepositories.includes(r)) {
				continue;
			}
			this.model.close(r);
			logger.debug(`<<< Exiting closeOtherRepositories(repository=${repository},args=${args})`);
		}
	}

	@command('git.openFile')
	async openFile(arg?: Resource | Uri, ...resourceStates: SourceControlResourceState[]): Promise<void> {
		const preserveFocus = arg instanceof Resource;

		let uris: Uri[] | undefined;

		if (arg instanceof Uri) {
			logger.debug(`>>> Entering openFile(arg=${arg},resourceStates=${resourceStates})`);
			if (isGitUri(arg)) {
				uris = [Uri.file(fromGitUri(arg).path)];
			} else if (arg.scheme === 'file') {
				uris = [arg];
			}
		} else {
			let resource = arg;
			logger.debug(`openFile(arg=${arg},resourceStates=${resourceStates}): resource → ${resource}`);

			if (!(resource instanceof Resource)) {
				// can happen when called from a keybinding
				resource = this.getSCMResource();
			}

			if (resource) {
				uris = ([resource, ...resourceStates] as Resource[])
					.filter(r => r.type !== Status.DELETED && r.type !== Status.INDEX_DELETED)
					.map(r => r.resourceUri);
			} else if (window.activeTextEditor) {
				uris = [window.activeTextEditor.document.uri];
			}
		}

		if (!uris) {
			return;
		}

		const activeTextEditor = window.activeTextEditor;
		// Must extract these now because opening a new document will change the activeTextEditor reference
		const previousVisibleRanges = activeTextEditor?.visibleRanges;
		const previousURI = activeTextEditor?.document.uri;
		const previousSelection = activeTextEditor?.selection;

		for (const uri of uris) {
			const opts: TextDocumentShowOptions = {
				preserveFocus,
				preview: false,
				viewColumn: ViewColumn.Active
			};

			await commands.executeCommand('vscode.open', uri, {
				...opts,
				override: arg instanceof Resource && arg.type === Status.BOTH_MODIFIED ? false : undefined
			});

			const document = window.activeTextEditor?.document;

			// If the document doesn't match what we opened then don't attempt to select the range
			// Additionally if there was no previous document we don't have information to select a range
			if (document?.uri.toString() !== uri.toString() || !activeTextEditor || !previousURI || !previousSelection) {
				continue;
			}

			// Check if active text editor has same path as other editor. we cannot compare via
			// URI.toString() here because the schemas can be different. Instead we just go by path.
			if (previousURI.path === uri.path && document) {
				// preserve not only selection but also visible range
				opts.selection = previousSelection;
				const editor = await window.showTextDocument(document, opts);
				logger.debug(`openFile(arg=${arg},resourceStates=${resourceStates}): editor → ${editor}`);
				// This should always be defined but just in case
				if (previousVisibleRanges && previousVisibleRanges.length > 0) {
					let rangeToReveal = previousVisibleRanges[0];
					if (previousSelection && previousVisibleRanges.length > 1) {
						// In case of multiple visible ranges, find the one that intersects with the selection
						rangeToReveal = previousVisibleRanges.find(r => r.intersection(previousSelection)) ?? rangeToReveal;
					}
					editor.revealRange(rangeToReveal);
					logger.debug(`openFile(arg=${arg},resourceStates=${resourceStates}): rangeToReveal → ${rangeToReveal}`);
				}
			}
		}
	}

	@command('git.openFile2')
	async openFile2(arg?: Resource | Uri, ...resourceStates: SourceControlResourceState[]): Promise<void> {
		logger.debug(`>>> Entering openFile2(arg=${arg},resourceStates=${resourceStates})`);
		this.openFile(arg, ...resourceStates);
		logger.debug(`<<< Exiting openFile2(arg=${arg},resourceStates=${resourceStates})`);
	}

	@command('git.openHEADFile')
	async openHEADFile(arg?: Resource | Uri): Promise<void> {
		let resource: Resource | undefined = undefined;
		const preview = !(arg instanceof Resource);
		logger.debug(`openHEADFile(arg=${arg}): preview → ${preview}`);

		if (arg instanceof Resource) {
			logger.debug(`>>> Entering openHEADFile(arg=${arg})`);
			logger.debug(`<<< Exiting openHEADFile(arg=${arg})`);
			resource = arg;
		} else if (arg instanceof Uri) {
			resource = this.getSCMResource(arg);
		} else {
			resource = this.getSCMResource();
		}

		if (!resource) {
			return;
		}

		const HEAD = resource.leftUri;
		const basename = path.basename(resource.resourceUri.fsPath);
		logger.debug(`openHEADFile(arg=${arg}): basename → ${basename}`);
		const title = `${basename} (HEAD)`;
		logger.debug(`openHEADFile(arg=${arg}): title → ${title}`);

		if (!HEAD) {
			window.showWarningMessage(l10n.t('HEAD version of "{0}" is not available.', path.basename(resource.resourceUri.fsPath)));
			return;
		}

		const opts: TextDocumentShowOptions = {
			preview
		};

		return await commands.executeCommand<void>('vscode.open', HEAD, opts, title);
	}

	@command('git.openChange')
	async openChange(arg?: Resource | Uri, ...resourceStates: SourceControlResourceState[]): Promise<void> {
		let resources: Resource[] | undefined = undefined;

		if (arg instanceof Uri) {
			logger.debug(`>>> Entering openChange(arg=${arg},resourceStates=${resourceStates})`);
			const resource = this.getSCMResource(arg);
			if (resource !== undefined) {
				logger.debug(`openChange(arg=${arg},resourceStates=${resourceStates}): resource → ${resource}`);
				resources = [resource];
			}
		} else {
			let resource: Resource | undefined = undefined;

			if (arg instanceof Resource) {
				resource = arg;
			} else {
				resource = this.getSCMResource();
			}

			if (resource) {
				resources = [...resourceStates as Resource[], resource];
			}
		}

		if (!resources) {
			return;
		}

		for (const resource of resources) {
			await resource.openChange();
		}
	}

	@command('git.compareWithWorkspace')
	async compareWithWorkspace(resource?: Resource): Promise<void> {
		if (!resource) {
			logger.debug(`>>> Entering compareWithWorkspace(resource=${resource})`);
			logger.debug(`<<< Exiting compareWithWorkspace(resource=${resource})`);
			return;
		}

		await resource.compareWithWorkspace();
	}

	@command('git.rename', { repository: true })
	async rename(repository: Repository, fromUri: Uri | undefined): Promise<void> {
		fromUri = fromUri ?? window.activeTextEditor?.document.uri;

		if (!fromUri) {
			logger.debug(`>>> Entering rename(repository=${repository},fromUri=${fromUri})`);
			logger.debug(`<<< Exiting rename(repository=${repository},fromUri=${fromUri})`);
			return;
		}

		const from = relativePath(repository.root, fromUri.fsPath);
		let to = await window.showInputBox({
			value: from,
			valueSelection: [from.length - path.basename(from).length, from.length]
		});

		logger.debug(`rename(repository=${repository},fromUri=${fromUri}): from → ${from}`);
		to = to?.trim();
		logger.debug(`rename(repository=${repository},fromUri=${fromUri}): to → ${to}`);

		if (!to) {
			return;
		}

		await repository.move(from, to);
		logger.info(`rename(repository,fromUri)=${repository},${fromUri}: database operation took ${Date.now() - startTime} ms`);

		// Close active editor and open the renamed file
		await commands.executeCommand('workbench.action.closeActiveEditor');
		await commands.executeCommand('vscode.open', Uri.file(path.join(repository.root, to)), { viewColumn: ViewColumn.Active });
	}

	@command('git.delete')
	async delete(uri: Uri | undefined): Promise<void> {
		const activeDocument = window.activeTextEditor?.document;
		uri = uri ?? activeDocument?.uri;
		if (!uri) {
			return;
		}

		const repository = this.model.getRepository(uri);
		logger.debug(`delete(uri=${uri}): repository → ${repository}`);
		if (!repository) {
			return;
		}

		const allChangedResources = [
			...repository.workingTreeGroup.resourceStates,
			...repository.indexGroup.resourceStates,
			...repository.mergeGroup.resourceStates,
			...repository.untrackedGroup.resourceStates
		];

		// Check if file has uncommitted changes
		const uriString = uri.toString();
		logger.debug(`delete(uri=${uri}): uriString → ${uriString}`);
		if (allChangedResources.some(o => pathEquals(o.resourceUri.toString(), uriString))) {
			window.showInformationMessage(l10n.t('Git: Delete can only be performed on committed files without uncommitted changes.'));
			return;
		}

		await repository.rm([uri]);
		logger.info(`delete(uri)=${uri}: database operation took ${Date.now() - startTime} ms`);

		// Close the active editor if it's not dirty
		if (activeDocument && !activeDocument.isDirty && pathEquals(activeDocument.uri.toString(), uriString)) {
			await commands.executeCommand('workbench.action.closeActiveEditor');
		}
	}

	@command('git.stage')
	async stage(...resourceStates: SourceControlResourceState[]): Promise<void> {
		this.logger.debug(`[CommandCenter][stage] git.stage ${resourceStates.length} `);

		resourceStates = resourceStates.filter(s => !!s);

		if (resourceStates.length === 0 || (resourceStates[0] && !(resourceStates[0].resourceUri instanceof Uri))) {
			logger.debug(`>>> Entering stage(resourceStates=${resourceStates})`);
			const resource = this.getSCMResource();

			this.logger.debug(`[CommandCenter][stage] git.stage.getSCMResource ${resource ? resource.resourceUri.toString() : null} `);

			if (!resource) {
				return;
			}

			logger.error(`Exception in stage(resourceStates=${resourceStates}): ${(err as Error).message}`, err);
			resourceStates = [resource];
		}

		const selection = resourceStates.filter(s => s instanceof Resource) as Resource[];
		const { resolved, unresolved, deletionConflicts } = await categorizeResourceByResolution(selection);

		if (unresolved.length > 0) {
			const message = unresolved.length > 1
				? l10n.t('Are you sure you want to stage {0} files with merge conflicts?', unresolved.length)
				: l10n.t('Are you sure you want to stage {0} with merge conflicts?', path.basename(unresolved[0].resourceUri.fsPath));

			const yes = l10n.t('Yes');
			const pick = await window.showWarningMessage(message, { modal: true }, yes);

			if (pick !== yes) {
				return;
			}
		}

		try {
			await this.runByRepository(deletionConflicts.map(r => r.resourceUri), async (repository, resources) => {
				for (const resource of resources) {
					await this._stageDeletionConflict(repository, resource);
				}
			});
		} catch (err) {
			if (/Cancelled/.test(err.message)) {
				return;
			}

			throw err;
		}

		const workingTree = selection.filter(s => s.resourceGroupType === ResourceGroupType.WorkingTree);
		const untracked = selection.filter(s => s.resourceGroupType === ResourceGroupType.Untracked);
		const scmResources = [...workingTree, ...untracked, ...resolved, ...unresolved];

		this.logger.debug(`[CommandCenter][stage] git.stage.scmResources ${scmResources.length} `);
		if (!scmResources.length) {
			return;
		}

		const resources = scmResources.map(r => r.resourceUri);
		await this.runByRepository(resources, async (repository, resources) => repository.add(resources));
		logger.info(`stage(resourceStates)=${resourceStates}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.stageAll', { repository: true })
	async stageAll(repository: Repository): Promise<void> {
		const resources = [...repository.workingTreeGroup.resourceStates, ...repository.untrackedGroup.resourceStates];
		const uris = resources.map(r => r.resourceUri);
		logger.debug(`stageAll(repository=${repository}): uris → ${uris}`);

		if (uris.length > 0) {
			logger.debug(`>>> Entering stageAll(repository=${repository})`);
			const config = workspace.getConfiguration('git', Uri.file(repository.root));
			const untrackedChanges = config.get<'mixed' | 'separate' | 'hidden'>('untrackedChanges');
			await repository.add(uris, untrackedChanges === 'mixed' ? undefined : { update: true });
			logger.debug(`<<< Exiting stageAll(repository=${repository})`);
		}
	}

	private async _stageDeletionConflict(repository: Repository, uri: Uri): Promise<void> {
		const uriString = uri.toString();
		logger.debug(`_stageDeletionConflict(repository=${repository},uri=${uri}): uriString → ${uriString}`);
		const resource = repository.mergeGroup.resourceStates.filter(r => r.resourceUri.toString() === uriString)[0];
		logger.debug(`_stageDeletionConflict(repository=${repository},uri=${uri}): resource → ${resource}`);

		if (!resource) {
			logger.debug(`>>> Entering _stageDeletionConflict(repository=${repository},uri=${uri})`);
			logger.debug(`<<< Exiting _stageDeletionConflict(repository=${repository},uri=${uri})`);
			return;
		}

		if (resource.type === Status.DELETED_BY_THEM) {
			const keepIt = l10n.t('Keep Our Version');
			const deleteIt = l10n.t('Delete File');
			const result = await window.showInformationMessage(l10n.t('File "{0}" was deleted by them and modified by us.\n\nWhat would you like to do?', path.basename(uri.fsPath)), { modal: true }, keepIt, deleteIt);

			const startTime: number = Date.now();
			if (result === keepIt) {
				await repository.add([uri]);
				logger.info(`_stageDeletionConflict(repository,uri)=${repository},${uri}: database operation took ${Date.now() - startTime} ms`);
			} else if (result === deleteIt) {
				await repository.rm([uri]);
			} else {
				throw new Error('Cancelled');
			}
		} else if (resource.type === Status.DELETED_BY_US) {
			const keepIt = l10n.t('Keep Their Version');
			logger.debug(`_stageDeletionConflict(repository=${repository},uri=${uri}): keepIt → ${keepIt}`);
			const deleteIt = l10n.t('Delete File');
			logger.debug(`_stageDeletionConflict(repository=${repository},uri=${uri}): deleteIt → ${deleteIt}`);
			const result = await window.showInformationMessage(l10n.t('File "{0}" was deleted by us and modified by them.\n\nWhat would you like to do?', path.basename(uri.fsPath)), { modal: true }, keepIt, deleteIt);

			if (result === keepIt) {
				await repository.add([uri]);
			} else if (result === deleteIt) {
				await repository.rm([uri]);
			} else {
				throw new Error('Cancelled');
			}
		}
	}

	@command('git.stageAllTracked', { repository: true })
	async stageAllTracked(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering stageAllTracked(repository=${repository})`);
		const resources = repository.workingTreeGroup.resourceStates
			.filter(r => r.type !== Status.UNTRACKED && r.type !== Status.IGNORED);
		const uris = resources.map(r => r.resourceUri);
		logger.debug(`stageAllTracked(repository=${repository}): uris → ${uris}`);

		await repository.add(uris);
	}

	@command('git.stageAllUntracked', { repository: true })
	async stageAllUntracked(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering stageAllUntracked(repository=${repository})`);
		const resources = [...repository.workingTreeGroup.resourceStates, ...repository.untrackedGroup.resourceStates]
			.filter(r => r.type === Status.UNTRACKED || r.type === Status.IGNORED);
		const uris = resources.map(r => r.resourceUri);
		logger.debug(`stageAllUntracked(repository=${repository}): uris → ${uris}`);

		await repository.add(uris);
	}

	@command('git.stageAllMerge', { repository: true })
	async stageAllMerge(repository: Repository): Promise<void> {
		const resources = repository.mergeGroup.resourceStates.filter(s => s instanceof Resource) as Resource[];
		logger.debug(`stageAllMerge(repository=${repository}): resources → ${resources}`);
		const { merge, unresolved, deletionConflicts } = await categorizeResourceByResolution(resources);

		try {
			for (const deletionConflict of deletionConflicts) {
				logger.debug(`>>> Entering stageAllMerge(repository=${repository})`);
				logger.error(`Exception in stageAllMerge(repository=${repository}): ${(err as Error).message}`, err);
				logger.debug(`<<< Exiting stageAllMerge(repository=${repository})`);
				await this._stageDeletionConflict(repository, deletionConflict.resourceUri);
			}
		} catch (err) {
			if (/Cancelled/.test(err.message)) {
				return;
			}

			throw err;
		}

		if (unresolved.length > 0) {
			const message = unresolved.length > 1
				? l10n.t('Are you sure you want to stage {0} files with merge conflicts?', merge.length)
				: l10n.t('Are you sure you want to stage {0} with merge conflicts?', path.basename(merge[0].resourceUri.fsPath));

			const yes = l10n.t('Yes');
			logger.debug(`stageAllMerge(repository=${repository}): yes → ${yes}`);
			const pick = await window.showWarningMessage(message, { modal: true }, yes);
			logger.debug(`stageAllMerge(repository=${repository}): pick → ${pick}`);

			if (pick !== yes) {
				return;
			}
		}

		const uris = resources.map(r => r.resourceUri);
		logger.debug(`stageAllMerge(repository=${repository}): uris → ${uris}`);

		if (uris.length > 0) {
			await repository.add(uris);
		}
	}

	@command('git.stageChange')
	async stageChange(uri: Uri, changes: LineChange[], index: number): Promise<void> {
		if (!uri) {
			logger.debug(`>>> Entering stageChange(uri=${uri},changes=${changes},index=${index})`);
			logger.debug(`<<< Exiting stageChange(uri=${uri},changes=${changes},index=${index})`);
			return;
		}

		const textEditor = window.visibleTextEditors.filter(e => e.document.uri.toString() === uri.toString())[0];
		logger.debug(`stageChange(uri=${uri},changes=${changes},index=${index}): textEditor → ${textEditor}`);

		if (!textEditor) {
			return;
		}

		await this._stageChanges(textEditor, [changes[index]]);

		const firstStagedLine = changes[index].modifiedStartLineNumber;
		textEditor.selections = [new Selection(firstStagedLine, 0, firstStagedLine, 0)];
	}

	@command('git.diff.stageHunk')
	async diffStageHunk(changes: DiffEditorSelectionHunkToolbarContext | undefined): Promise<void> {
		if (changes) {
			logger.debug(`>>> Entering diffStageHunk(changes=${changes})`);
			logger.debug(`<<< Exiting diffStageHunk(changes=${changes})`);
			this.diffStageHunkOrSelection(changes);
		} else {
			await this.stageHunkAtCursor();
		}
	}

	@command('git.diff.stageSelection')
	async diffStageSelection(changes: DiffEditorSelectionHunkToolbarContext | undefined): Promise<void> {
		logger.debug(`>>> Entering diffStageSelection(changes=${changes})`);
		this.diffStageHunkOrSelection(changes);
		logger.debug(`<<< Exiting diffStageSelection(changes=${changes})`);
	}

	async diffStageHunkOrSelection(changes: DiffEditorSelectionHunkToolbarContext | undefined): Promise<void> {
		if (!changes) {
			logger.debug(`>>> Entering diffStageHunkOrSelection(changes=${changes})`);
			return;
		}

		let modifiedUri = changes.modifiedUri;
		logger.debug(`diffStageHunkOrSelection(changes=${changes}): modifiedUri → ${modifiedUri}`);
		let modifiedDocument: TextDocument | undefined;

		if (!modifiedUri) {
			const textEditor = window.activeTextEditor;
			if (!textEditor) {
				return;
			}
			modifiedDocument = textEditor.document;
			modifiedUri = modifiedDocument.uri;
		}

		if (modifiedUri.scheme !== 'file') {
			return;
		}

		if (!modifiedDocument) {
			modifiedDocument = await workspace.openTextDocument(modifiedUri);
		}

		const result = changes.originalWithModifiedChanges;
		await this.runByRepository(modifiedUri, async (repository, resource) =>
			await repository.stage(resource, result, modifiedDocument.encoding));
	}

	private async stageHunkAtCursor(): Promise<void> {
		const textEditor = window.activeTextEditor;

		if (!textEditor) {
			logger.debug('>>> Entering stageHunkAtCursor()');
			logger.debug('<<< Exiting stageHunkAtCursor()');
			return;
		}

		const workingTreeDiffInformation = getWorkingTreeDiffInformation(textEditor);
		logger.debug(`stageHunkAtCursor(): workingTreeDiffInformation → ${workingTreeDiffInformation}`);
		if (!workingTreeDiffInformation) {
			return;
		}

		const workingTreeLineChanges = toLineChanges(workingTreeDiffInformation);
		logger.debug(`stageHunkAtCursor(): workingTreeLineChanges → ${workingTreeLineChanges}`);
		const modifiedDocument = textEditor.document;
		const cursorPosition = textEditor.selection.active;

		// Find the hunk that contains the cursor position
		const hunkAtCursor = workingTreeLineChanges.find(change => {
			const hunkRange = getModifiedRange(modifiedDocument, change);
			return hunkRange.contains(cursorPosition);
		});

		if (!hunkAtCursor) {
			window.showInformationMessage(l10n.t('No hunk found at cursor position.'));
			return;
		}

		await this._stageChanges(textEditor, [hunkAtCursor]);
	}

	@command('git.stageSelectedRanges')
	async stageSelectedChanges(): Promise<void> {
		const textEditor = window.activeTextEditor;

		if (!textEditor) {
			logger.debug('>>> Entering stageSelectedChanges()');
			logger.debug('<<< Exiting stageSelectedChanges()');
			return;
		}

		const workingTreeDiffInformation = getWorkingTreeDiffInformation(textEditor);
		logger.debug(`stageSelectedChanges(): workingTreeDiffInformation → ${workingTreeDiffInformation}`);
		if (!workingTreeDiffInformation) {
			return;
		}

		const workingTreeLineChanges = toLineChanges(workingTreeDiffInformation);
		logger.debug(`stageSelectedChanges(): workingTreeLineChanges → ${workingTreeLineChanges}`);

		this.logger.trace(`[CommandCenter][stageSelectedChanges] diffInformation: ${JSON.stringify(workingTreeDiffInformation)}`);
		this.logger.trace(`[CommandCenter][stageSelectedChanges] diffInformation changes: ${JSON.stringify(workingTreeLineChanges)}`);

		const modifiedDocument = textEditor.document;
		const selectedLines = toLineRanges(textEditor.selections, modifiedDocument);
		logger.debug(`stageSelectedChanges(): selectedLines → ${selectedLines}`);
		const selectedChanges = workingTreeLineChanges
			.map(change => selectedLines.reduce<LineChange | null>((result, range) => result || intersectDiffWithRange(modifiedDocument, change, range), null))
			.filter(d => !!d) as LineChange[];

		this.logger.trace(`[CommandCenter][stageSelectedChanges] selectedChanges: ${JSON.stringify(selectedChanges)}`);

		if (!selectedChanges.length) {
			window.showInformationMessage(l10n.t('The selection range does not contain any changes.'));
			return;
		}

		await this._stageChanges(textEditor, selectedChanges);
	}

	@command('git.stageFile')
	async stageFile(uri: Uri): Promise<void> {
		uri = uri ?? window.activeTextEditor?.document.uri;

		if (!uri) {
			logger.debug(`>>> Entering stageFile(uri=${uri})`);
			return;
		}

		const repository = this.model.getRepository(uri);
		logger.debug(`stageFile(uri=${uri}): repository → ${repository}`);
		if (!repository) {
			return;
		}

		const resources = [
			...repository.workingTreeGroup.resourceStates,
			...repository.untrackedGroup.resourceStates]
			.filter(r => r.multiFileDiffEditorModifiedUri?.toString() === uri.toString() || r.multiDiffEditorOriginalUri?.toString() === uri.toString())
			.map(r => r.resourceUri);

		if (resources.length === 0) {
			return;
		}

		await repository.add(resources);
		logger.info(`stageFile(uri)=${uri}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.acceptMerge')
	async acceptMerge(_uri: Uri | unknown): Promise<void> {
		const { activeTab } = window.tabGroups.activeTabGroup;
		if (!activeTab) {
			logger.debug(`>>> Entering acceptMerge(_uri=${_uri})`);
			return;
		}

		if (!(activeTab.input instanceof TabInputTextMerge)) {
			return;
		}

		const uri = activeTab.input.result;

		const repository = this.model.getRepository(uri);
		logger.debug(`acceptMerge(_uri=${_uri}): repository → ${repository}`);
		if (!repository) {
			console.log(`FAILED to complete merge because uri ${uri.toString()} doesn't belong to any repository`);
			return;
		}

		const result = await commands.executeCommand('mergeEditor.acceptMerge') as { successful: boolean };
		if (result.successful) {
			await repository.add([uri]);
			logger.info(`acceptMerge(_uri)=${_uri}: database operation took ${Date.now() - startTime} ms`);
			await commands.executeCommand('workbench.view.scm');
		}

		/*
		if (!(uri instanceof Uri)) {
			return;
		}




		// make sure to save the merged document
		const doc = workspace.textDocuments.find(doc => doc.uri.toString() === uri.toString());
		logger.debug(`acceptMerge(_uri=${_uri}): doc → ${doc}`);
		if (!doc) {
			console.log(`FAILED to complete merge because uri ${uri.toString()} doesn't match a document`);
			return;
		}
		if (doc.isDirty) {
			await doc.save();
		}

		// find the merge editor tabs for the resource in question and close them all
		let didCloseTab = false;
		logger.debug(`acceptMerge(_uri=${_uri}): didCloseTab → ${didCloseTab}`);
		const mergeEditorTabs = window.tabGroups.all.map(group => group.tabs.filter(tab => tab.input instanceof TabInputTextMerge && tab.input.result.toString() === uri.toString())).flat();
		logger.debug(`acceptMerge(_uri=${_uri}): mergeEditorTabs → ${mergeEditorTabs}`);
		if (mergeEditorTabs.includes(activeTab)) {
			didCloseTab = await window.tabGroups.close(mergeEditorTabs, true);
		}

		// Only stage if the merge editor has been successfully closed. That means all conflicts have been
		// handled or unhandled conflicts are OK by the user.
		if (didCloseTab) {
			await repository.add([uri]);
			await commands.executeCommand('workbench.view.scm');
		}*/
	}

	@command('git.runGitMerge')
	async runGitMergeNoDiff3(): Promise<void> {
		logger.debug('>>> Entering runGitMergeNoDiff3()');
		await this.runGitMerge(false);
		logger.debug('<<< Exiting runGitMergeNoDiff3()');
	}

	@command('git.runGitMergeDiff3')
	async runGitMergeDiff3(): Promise<void> {
		logger.debug('>>> Entering runGitMergeDiff3()');
		await this.runGitMerge(true);
		logger.debug('<<< Exiting runGitMergeDiff3()');
	}

	private async runGitMerge(diff3: boolean): Promise<void> {
		const { activeTab } = window.tabGroups.activeTabGroup;
		if (!activeTab) {
			logger.debug(`>>> Entering runGitMerge(diff3=${diff3})`);
			return;
		}

		const input = activeTab.input;
		if (!(input instanceof TabInputTextMerge)) {
			return;
		}

		const result = await this.git.mergeFile({
			basePath: input.base.fsPath,
			input1Path: input.input1.fsPath,
			input2Path: input.input2.fsPath,
			diff3,
		});

		const doc = workspace.textDocuments.find(doc => doc.uri.toString() === input.result.toString());
		logger.debug(`runGitMerge(diff3=${diff3}): doc → ${doc}`);
		if (!doc) {
			return;
		}
		const e = new WorkspaceEdit();

		e.replace(
			input.result,
			new Range(
				new Position(0, 0),
				new Position(doc.lineCount, 0),
			),
			result
		);
		await workspace.applyEdit(e);
	}

	private async _stageChanges(textEditor: TextEditor, changes: LineChange[]): Promise<void> {
		const modifiedDocument = textEditor.document;
		const modifiedUri = modifiedDocument.uri;

		if (modifiedUri.scheme !== 'file') {
			logger.debug(`>>> Entering _stageChanges(textEditor=${textEditor},changes=${changes})`);
			return;
		}

		const originalUri = toGitUri(modifiedUri, '~');
		logger.debug(`_stageChanges(textEditor=${textEditor},changes=${changes}): originalUri → ${originalUri}`);
		const originalDocument = await workspace.openTextDocument(originalUri);
		logger.debug(`_stageChanges(textEditor=${textEditor},changes=${changes}): originalDocument → ${originalDocument}`);
		const result = applyLineChanges(originalDocument, modifiedDocument, changes);

		await this.runByRepository(modifiedUri, async (repository, resource) =>
			await repository.stage(resource, result, modifiedDocument.encoding));
	}

	@command('git.revertChange')
	async revertChange(uri: Uri, changes: LineChange[], index: number): Promise<void> {
		if (!uri) {
			logger.debug(`>>> Entering revertChange(uri=${uri},changes=${changes},index=${index})`);
			logger.debug(`<<< Exiting revertChange(uri=${uri},changes=${changes},index=${index})`);
			return;
		}

		const textEditor = window.visibleTextEditors.filter(e => e.document.uri.toString() === uri.toString())[0];
		logger.debug(`revertChange(uri=${uri},changes=${changes},index=${index}): textEditor → ${textEditor}`);

		if (!textEditor) {
			return;
		}

		await this._revertChanges(textEditor, [...changes.slice(0, index), ...changes.slice(index + 1)]);

		const firstStagedLine = changes[index].modifiedStartLineNumber;
		textEditor.selections = [new Selection(firstStagedLine, 0, firstStagedLine, 0)];
	}

	@command('git.revertSelectedRanges')
	async revertSelectedRanges(): Promise<void> {
		const textEditor = window.activeTextEditor;

		if (!textEditor) {
			logger.debug('>>> Entering revertSelectedRanges()');
			return;
		}

		const workingTreeDiffInformation = getWorkingTreeDiffInformation(textEditor);
		logger.debug(`revertSelectedRanges(): workingTreeDiffInformation → ${workingTreeDiffInformation}`);
		if (!workingTreeDiffInformation) {
			return;
		}

		const workingTreeLineChanges = toLineChanges(workingTreeDiffInformation);
		logger.debug(`revertSelectedRanges(): workingTreeLineChanges → ${workingTreeLineChanges}`);

		this.logger.trace(`[CommandCenter][revertSelectedRanges] diffInformation: ${JSON.stringify(workingTreeDiffInformation)}`);
		this.logger.trace(`[CommandCenter][revertSelectedRanges] diffInformation changes: ${JSON.stringify(workingTreeLineChanges)}`);

		const modifiedDocument = textEditor.document;
		const selections = textEditor.selections;
		const selectedChanges = workingTreeLineChanges.filter(change => {
			const modifiedRange = getModifiedRange(modifiedDocument, change);
			return selections.every(selection => !selection.intersection(modifiedRange));
		});

		if (selectedChanges.length === workingTreeLineChanges.length) {
			window.showInformationMessage(l10n.t('The selection range does not contain any changes.'));
			return;
		}

		this.logger.trace(`[CommandCenter][revertSelectedRanges] selectedChanges: ${JSON.stringify(selectedChanges)}`);

		const selectionsBeforeRevert = textEditor.selections;
		await this._revertChanges(textEditor, selectedChanges);
		textEditor.selections = selectionsBeforeRevert;
	}

	private async _revertChanges(textEditor: TextEditor, changes: LineChange[]): Promise<void> {
		const modifiedDocument = textEditor.document;
		const modifiedUri = modifiedDocument.uri;

		if (modifiedUri.scheme !== 'file') {
			logger.debug(`>>> Entering _revertChanges(textEditor=${textEditor},changes=${changes})`);
			logger.debug(`<<< Exiting _revertChanges(textEditor=${textEditor},changes=${changes})`);
			return;
		}

		const originalUri = toGitUri(modifiedUri, '~');
		logger.debug(`_revertChanges(textEditor=${textEditor},changes=${changes}): originalUri → ${originalUri}`);
		const originalDocument = await workspace.openTextDocument(originalUri);
		logger.debug(`_revertChanges(textEditor=${textEditor},changes=${changes}): originalDocument → ${originalDocument}`);
		const visibleRangesBeforeRevert = textEditor.visibleRanges;
		const result = applyLineChanges(originalDocument, modifiedDocument, changes);

		const edit = new WorkspaceEdit();
		logger.debug(`_revertChanges(textEditor=${textEditor},changes=${changes}): edit → ${edit}`);
		edit.replace(modifiedUri, new Range(new Position(0, 0), modifiedDocument.lineAt(modifiedDocument.lineCount - 1).range.end), result);
		workspace.applyEdit(edit);

		await modifiedDocument.save();

		textEditor.revealRange(visibleRangesBeforeRevert[0]);
	}

	@command('git.unstage')
	async unstage(...resourceStates: SourceControlResourceState[]): Promise<void> {
		resourceStates = resourceStates.filter(s => !!s);

		if (resourceStates.length === 0 || (resourceStates[0] && !(resourceStates[0].resourceUri instanceof Uri))) {
			logger.debug(`>>> Entering unstage(resourceStates=${resourceStates})`);
			const resource = this.getSCMResource();

			logger.debug(`unstage(resourceStates=${resourceStates}): resource → ${resource}`);
			if (!resource) {
				return;
			}

			resourceStates = [resource];
		}

		logger.debug(`unstage(resourceStates=${resourceStates}): resourceStates → ${resourceStates}`);
		const scmResources = resourceStates
			.filter(s => s instanceof Resource && s.resourceGroupType === ResourceGroupType.Index) as Resource[];

		if (!scmResources.length) {
			return;
		}

		const resources = scmResources.map(r => r.resourceUri);
		await this.runByRepository(resources, async (repository, resources) => repository.revert(resources));
		logger.debug(`unstage(resourceStates=${resourceStates}): resources → ${resources}`);
	}

	@command('git.unstageAll', { repository: true })
	async unstageAll(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering unstageAll(repository=${repository})`);
		await repository.revert([]);
	}

	@command('git.unstageSelectedRanges')
	async unstageSelectedRanges(): Promise<void> {
		const textEditor = window.activeTextEditor;

		if (!textEditor) {
			logger.debug('>>> Entering unstageSelectedRanges()');
			return;
		}

		const modifiedDocument = textEditor.document;
		const modifiedUri = modifiedDocument.uri;

		const repository = this.model.getRepository(modifiedUri);
		logger.debug(`unstageSelectedRanges(): repository → ${repository}`);
		if (!repository) {
			return;
		}

		const resource = repository.indexGroup.resourceStates
			.find(r => pathEquals(r.resourceUri.fsPath, modifiedUri.fsPath));
		if (!resource) {
			return;
		}

		const indexDiffInformation = getIndexDiffInformation(textEditor);
		logger.debug(`unstageSelectedRanges(): indexDiffInformation → ${indexDiffInformation}`);
		if (!indexDiffInformation) {
			return;
		}

		const indexLineChanges = toLineChanges(indexDiffInformation);
		logger.debug(`unstageSelectedRanges(): indexLineChanges → ${indexLineChanges}`);

		this.logger.trace(`[CommandCenter][unstageSelectedRanges] diffInformation: ${JSON.stringify(indexDiffInformation)}`);
		this.logger.trace(`[CommandCenter][unstageSelectedRanges] diffInformation changes: ${JSON.stringify(indexLineChanges)}`);

		const originalUri = toGitUri(resource.original, 'HEAD');
		logger.debug(`unstageSelectedRanges(): originalUri → ${originalUri}`);
		const originalDocument = await workspace.openTextDocument(originalUri);
		logger.debug(`unstageSelectedRanges(): originalDocument → ${originalDocument}`);
		const selectedLines = toLineRanges(textEditor.selections, modifiedDocument);
		logger.debug(`unstageSelectedRanges(): selectedLines → ${selectedLines}`);

		const selectedDiffs = indexLineChanges
			.map(change => selectedLines.reduce<LineChange | null>((result, range) => result || intersectDiffWithRange(modifiedDocument, change, range), null))
			.filter(c => !!c) as LineChange[];

		if (!selectedDiffs.length) {
			window.showInformationMessage(l10n.t('The selection range does not contain any changes.'));
			return;
		}

		this.logger.trace(`[CommandCenter][unstageSelectedRanges] selectedDiffs: ${JSON.stringify(selectedDiffs)}`);

		// if (modifiedUri.scheme === 'file') {
		// 	// Editor
		// 	this.logger.trace(`[CommandCenter][unstageSelectedRanges] changes: ${JSON.stringify(selectedDiffs)}`);
		// 	await this._unstageChanges(textEditor, selectedDiffs);
		// 	return;
		// }

		const selectedDiffsInverted = selectedDiffs.map(invertLineChange);
		logger.debug(`unstageSelectedRanges(): selectedDiffsInverted → ${selectedDiffsInverted}`);
		this.logger.trace(`[CommandCenter][unstageSelectedRanges] selectedDiffsInverted: ${JSON.stringify(selectedDiffsInverted)}`);

		const result = applyLineChanges(modifiedDocument, originalDocument, selectedDiffsInverted);
		await repository.stage(modifiedDocument.uri, result, modifiedDocument.encoding);
		logger.info(`unstageSelectedRanges()=: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.unstageFile')
	async unstageFile(uri: Uri): Promise<void> {
		uri = uri ?? window.activeTextEditor?.document.uri;

		if (!uri) {
			logger.debug(`>>> Entering unstageFile(uri=${uri})`);
			return;
		}

		const repository = this.model.getRepository(uri);
		logger.debug(`unstageFile(uri=${uri}): repository → ${repository}`);
		if (!repository) {
			return;
		}

		const resources = repository.indexGroup.resourceStates
			.filter(r => r.multiFileDiffEditorModifiedUri?.toString() === uri.toString() || r.multiDiffEditorOriginalUri?.toString() === uri.toString())
			.map(r => r.resourceUri);

		if (resources.length === 0) {
			return;
		}

		await repository.revert(resources);
		logger.info(`unstageFile(uri)=${uri}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.unstageChange')
	async unstageChange(uri: Uri, changes: LineChange[], index: number): Promise<void> {
		if (!uri) {
			logger.debug(`>>> Entering unstageChange(uri=${uri},changes=${changes},index=${index})`);
			logger.debug(`<<< Exiting unstageChange(uri=${uri},changes=${changes},index=${index})`);
			return;
		}

		const textEditor = window.visibleTextEditors.filter(e => e.document.uri.toString() === uri.toString())[0];
		logger.debug(`unstageChange(uri=${uri},changes=${changes},index=${index}): textEditor → ${textEditor}`);
		if (!textEditor) {
			return;
		}

		await this._unstageChanges(textEditor, [changes[index]]);
	}

	private async _unstageChanges(textEditor: TextEditor, changes: LineChange[]): Promise<void> {
		const modifiedDocument = textEditor.document;
		const modifiedUri = modifiedDocument.uri;

		if (modifiedUri.scheme !== 'file') {
			logger.debug(`>>> Entering _unstageChanges(textEditor=${textEditor},changes=${changes})`);
			return;
		}

		const workingTreeDiffInformation = getWorkingTreeDiffInformation(textEditor);
		logger.debug(`_unstageChanges(textEditor=${textEditor},changes=${changes}): workingTreeDiffInformation → ${workingTreeDiffInformation}`);
		if (!workingTreeDiffInformation) {
			return;
		}

		// Approach to unstage change(s):
		// - use file on disk as original document
		// - revert all changes from the working tree
		// - revert the specify change(s) from the index
		const workingTreeDiffs = toLineChanges(workingTreeDiffInformation);
		logger.debug(`_unstageChanges(textEditor=${textEditor},changes=${changes}): workingTreeDiffs → ${workingTreeDiffs}`);
		const workingTreeDiffsInverted = workingTreeDiffs.map(invertLineChange);
		logger.debug(`_unstageChanges(textEditor=${textEditor},changes=${changes}): workingTreeDiffsInverted → ${workingTreeDiffsInverted}`);
		const changesInverted = changes.map(invertLineChange);
		logger.debug(`_unstageChanges(textEditor=${textEditor},changes=${changes}): changesInverted → ${changesInverted}`);
		const diffsInverted = [...changesInverted, ...workingTreeDiffsInverted].sort(compareLineChanges);
		logger.debug(`_unstageChanges(textEditor=${textEditor},changes=${changes}): diffsInverted → ${diffsInverted}`);

		const originalUri = toGitUri(modifiedUri, 'HEAD');
		logger.debug(`_unstageChanges(textEditor=${textEditor},changes=${changes}): originalUri → ${originalUri}`);
		const originalDocument = await workspace.openTextDocument(originalUri);
		logger.debug(`_unstageChanges(textEditor=${textEditor},changes=${changes}): originalDocument → ${originalDocument}`);
		const result = applyLineChanges(modifiedDocument, originalDocument, diffsInverted);

		await this.runByRepository(modifiedUri, async (repository, resource) =>
			await repository.stage(resource, result, modifiedDocument.encoding));
	}

	@command('git.clean')
	async clean(...resourceStates: SourceControlResourceState[]): Promise<void> {
		// Remove duplicate resources
		const resourceUris = new Set<string>();
		logger.debug(`>>> Entering clean(resourceStates=${resourceStates})`);
		resourceStates = resourceStates.filter(s => {
			if (s === undefined) {
				return false;
			}

			if (resourceUris.has(s.resourceUri.toString())) {
				return false;
			}

			resourceUris.add(s.resourceUri.toString());
			return true;
		});

		if (resourceStates.length === 0 || (resourceStates[0] && !(resourceStates[0].resourceUri instanceof Uri))) {
			const resource = this.getSCMResource();
			logger.debug(`clean(resourceStates=${resourceStates}): resource → ${resource}`);

			if (!resource) {
				return;
			}

			resourceStates = [resource];
		}

		const scmResources = resourceStates.filter(s => s instanceof Resource
			&& (s.resourceGroupType === ResourceGroupType.WorkingTree || s.resourceGroupType === ResourceGroupType.Untracked)) as Resource[];

		if (!scmResources.length) {
			return;
		}

		await this._cleanAll(scmResources);
		logger.debug(`<<< Exiting clean(resourceStates=${resourceStates})`);
	}

	@command('git.cleanAll', { repository: true })
	async cleanAll(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering cleanAll(repository=${repository})`);
		await this._cleanAll(repository.workingTreeGroup.resourceStates);
		logger.debug(`<<< Exiting cleanAll(repository=${repository})`);
	}

	@command('git.cleanAllTracked', { repository: true })
	async cleanAllTracked(repository: Repository): Promise<void> {
		const resources = repository.workingTreeGroup.resourceStates
			.filter(r => r.type !== Status.UNTRACKED && r.type !== Status.IGNORED);

		if (resources.length === 0) {
			logger.debug(`>>> Entering cleanAllTracked(repository=${repository})`);
			logger.debug(`<<< Exiting cleanAllTracked(repository=${repository})`);
			return;
		}

		await this._cleanTrackedChanges(resources);
	}

	@command('git.cleanAllUntracked', { repository: true })
	async cleanAllUntracked(repository: Repository): Promise<void> {
		const resources = [...repository.workingTreeGroup.resourceStates, ...repository.untrackedGroup.resourceStates]
			.filter(r => r.type === Status.UNTRACKED || r.type === Status.IGNORED);

		if (resources.length === 0) {
			logger.debug(`>>> Entering cleanAllUntracked(repository=${repository})`);
			logger.debug(`<<< Exiting cleanAllUntracked(repository=${repository})`);
			return;
		}

		await this._cleanUntrackedChanges(resources);
	}

	private async _cleanAll(resources: Resource[]): Promise<void> {
		if (resources.length === 0) {
			logger.debug(`>>> Entering _cleanAll(resources=${resources})`);
			return;
		}

		const trackedResources = resources.filter(r => r.type !== Status.UNTRACKED && r.type !== Status.IGNORED);
		logger.debug(`_cleanAll(resources=${resources}): trackedResources → ${trackedResources}`);
		const untrackedResources = resources.filter(r => r.type === Status.UNTRACKED || r.type === Status.IGNORED);
		logger.debug(`_cleanAll(resources=${resources}): untrackedResources → ${untrackedResources}`);

		if (untrackedResources.length === 0) {
			// Tracked files only
			await this._cleanTrackedChanges(resources);
		} else if (trackedResources.length === 0) {
			// Untracked files only
			await this._cleanUntrackedChanges(resources);
		} else {
			// Tracked & Untracked files
			const [untrackedMessage, untrackedMessageDetail] = this.getDiscardUntrackedChangesDialogDetails(untrackedResources);

			const trackedMessage = trackedResources.length === 1
				? l10n.t('\n\nAre you sure you want to discard changes in \'{0}\'?', path.basename(trackedResources[0].resourceUri.fsPath))
				: l10n.t('\n\nAre you sure you want to discard ALL changes in {0} files?', trackedResources.length);

			const yesTracked = trackedResources.length === 1
				? l10n.t('Discard 1 Tracked File')
				: l10n.t('Discard All {0} Tracked Files', trackedResources.length);

			const yesAll = l10n.t('Discard All {0} Files', resources.length);
			logger.debug(`_cleanAll(resources=${resources}): yesAll → ${yesAll}`);
			const pick = await window.showWarningMessage(`${untrackedMessage} ${untrackedMessageDetail}${trackedMessage}\n\nThis is IRREVERSIBLE!\nYour current working set will be FOREVER LOST if you proceed.`, { modal: true }, yesTracked, yesAll);
			logger.debug(`_cleanAll(resources=${resources}): pick → ${pick}`);

			if (pick === yesTracked) {
				resources = trackedResources;
			} else if (pick !== yesAll) {
				return;
			}

			const resourceUris = resources.map(r => r.resourceUri);
			await this.runByRepository(resourceUris, async (repository, resources) => repository.clean(resources));
			logger.debug(`_cleanAll(resources=${resources}): resourceUris → ${resourceUris}`);
		}
	}

	private async _cleanTrackedChanges(resources: Resource[]): Promise<void> {
		const allResourcesDeleted = resources.every(r => r.type === Status.DELETED);
		logger.debug(`_cleanTrackedChanges(resources=${resources}): allResourcesDeleted → ${allResourcesDeleted}`);

		const message = allResourcesDeleted
			? resources.length === 1
				? l10n.t('Are you sure you want to restore \'{0}\'?', path.basename(resources[0].resourceUri.fsPath))
				: l10n.t('Are you sure you want to restore ALL {0} files?', resources.length)
			: resources.length === 1
				? l10n.t('Are you sure you want to discard changes in \'{0}\'?', path.basename(resources[0].resourceUri.fsPath))
				: l10n.t('Are you sure you want to discard ALL changes in {0} files?\n\nThis is IRREVERSIBLE!\nYour current working set will be FOREVER LOST if you proceed.', resources.length);

		const yes = allResourcesDeleted
			? resources.length === 1
				? l10n.t('Restore File')
				: l10n.t('Restore All {0} Files', resources.length)
			: resources.length === 1
				? l10n.t('Discard File')
				: l10n.t('Discard All {0} Files', resources.length);

		const pick = await window.showWarningMessage(message, { modal: true }, yes);
		logger.debug(`_cleanTrackedChanges(resources=${resources}): pick → ${pick}`);

		if (pick !== yes) {
			logger.debug(`>>> Entering _cleanTrackedChanges(resources=${resources})`);
			return;
		}

		const resourceUris = resources.map(r => r.resourceUri);
		await this.runByRepository(resourceUris, async (repository, resources) => repository.clean(resources));
		logger.debug(`_cleanTrackedChanges(resources=${resources}): resourceUris → ${resourceUris}`);
	}

	private async _cleanUntrackedChanges(resources: Resource[]): Promise<void> {
		const [message, messageDetail, primaryAction] = this.getDiscardUntrackedChangesDialogDetails(resources);
		const pick = await window.showWarningMessage(message, { detail: messageDetail, modal: true }, primaryAction);
		logger.debug(`_cleanUntrackedChanges(resources=${resources}): pick → ${pick}`);

		if (pick !== primaryAction) {
			logger.debug(`>>> Entering _cleanUntrackedChanges(resources=${resources})`);
			return;
		}

		const resourceUris = resources.map(r => r.resourceUri);
		await this.runByRepository(resourceUris, async (repository, resources) => repository.clean(resources));
		logger.debug(`_cleanUntrackedChanges(resources=${resources}): resourceUris → ${resourceUris}`);
	}

	private getDiscardUntrackedChangesDialogDetails(resources: Resource[]): [string, string, string] {
		logger.debug(`>>> Entering getDiscardUntrackedChangesDialogDetails(resources=${resources})`);
		const config = workspace.getConfiguration('git');
		logger.debug(`getDiscardUntrackedChangesDialogDetails(resources=${resources}): config → ${config}`);
		const discardUntrackedChangesToTrash = config.get<boolean>('discardUntrackedChangesToTrash', true) && !isRemote && !isLinuxSnap;
		logger.debug(`getDiscardUntrackedChangesDialogDetails(resources=${resources}): discardUntrackedChangesToTrash → ${discardUntrackedChangesToTrash}`);

		const messageWarning = !discardUntrackedChangesToTrash
			? resources.length === 1
				? '\n\n' + l10n.t('This is IRREVERSIBLE!\nThis file will be FOREVER LOST if you proceed.')
				: '\n\n' + l10n.t('This is IRREVERSIBLE!\nThese files will be FOREVER LOST if you proceed.')
			: '';

		const message = resources.length === 1
			? l10n.t('Are you sure you want to DELETE the following untracked file: \'{0}\'?{1}', path.basename(resources[0].resourceUri.fsPath), messageWarning)
			: l10n.t('Are you sure you want to DELETE the {0} untracked files?{1}', resources.length, messageWarning);

		const messageDetail = discardUntrackedChangesToTrash
			? isWindows
				? resources.length === 1
					? l10n.t('You can restore this file from the Recycle Bin.')
					: l10n.t('You can restore these files from the Recycle Bin.')
				: resources.length === 1
					? l10n.t('You can restore this file from the Trash.')
					: l10n.t('You can restore these files from the Trash.')
			: '';

		const primaryAction = discardUntrackedChangesToTrash
			? isWindows
				? l10n.t('Move to Recycle Bin')
				: l10n.t('Move to Trash')
			: resources.length === 1
				? l10n.t('Delete File')
				: l10n.t('Delete All {0} Files', resources.length);

		logger.debug(`<<< Exiting getDiscardUntrackedChangesDialogDetails(resources=${resources})`);
		return [message, messageDetail, primaryAction];
	}

	private async smartCommit(
		repository: Repository,
		getCommitMessage: () => Promise<string | undefined>,
		opts: CommitOptions
	): Promise<void> {
		const config = workspace.getConfiguration('git', Uri.file(repository.root));
		logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): config → ${config}`);
		let promptToSaveFilesBeforeCommit = config.get<'always' | 'staged' | 'never'>('promptToSaveFilesBeforeCommit');
		logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): promptToSaveFilesBeforeCommit → ${promptToSaveFilesBeforeCommit}`);

		// migration
		if (typeof promptToSaveFilesBeforeCommit === 'boolean') {
			logger.debug(`>>> Entering smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts})`);
			logger.debug(`<<< Exiting smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts})`);
			promptToSaveFilesBeforeCommit = promptToSaveFilesBeforeCommit ? 'always' : 'never';
		}

		let enableSmartCommit = config.get<boolean>('enableSmartCommit') === true;
		logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): enableSmartCommit → ${enableSmartCommit}`);
		let noStagedChanges = repository.indexGroup.resourceStates.length === 0;
		logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): noStagedChanges → ${noStagedChanges}`);
		let noUnstagedChanges = repository.workingTreeGroup.resourceStates.length === 0;
		logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): noUnstagedChanges → ${noUnstagedChanges}`);

		if (!opts.empty) {
			if (promptToSaveFilesBeforeCommit !== 'never') {
				let documents = workspace.textDocuments
					.filter(d => !d.isUntitled && d.isDirty && isDescendant(repository.root, d.uri.fsPath));

				if (promptToSaveFilesBeforeCommit === 'staged' || repository.indexGroup.resourceStates.length > 0) {
					documents = documents
						.filter(d => repository.indexGroup.resourceStates.some(s => pathEquals(s.resourceUri.fsPath, d.uri.fsPath)));
				}

				if (documents.length > 0) {
					const message = documents.length === 1
						? l10n.t('The following file has unsaved changes which won\'t be included in the commit if you proceed: {0}.\n\nWould you like to save it before committing?', path.basename(documents[0].uri.fsPath))
						: l10n.t('There are {0} unsaved files.\n\nWould you like to save them before committing?', documents.length);
					const saveAndCommit = l10n.t('Save All & Commit Changes');
					logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): saveAndCommit → ${saveAndCommit}`);
					const commit = l10n.t('Commit Changes');
					const pick = await window.showWarningMessage(message, { modal: true }, saveAndCommit, commit);

					if (pick === saveAndCommit) {
						await Promise.all(documents.map(d => d.save()));

						// After saving the dirty documents, if there are any documents that are part of the
						// index group we have to add them back in order for the saved changes to be committed
						documents = documents
							.filter(d => repository.indexGroup.resourceStates.some(s => pathEquals(s.resourceUri.fsPath, d.uri.fsPath)));
							const startTime: number = Date.now();
						await repository.add(documents.map(d => d.uri));

						noStagedChanges = repository.indexGroup.resourceStates.length === 0;
						noUnstagedChanges = repository.workingTreeGroup.resourceStates.length === 0;
					} else if (pick !== commit) {
						logger.debug(`>>> Entering commit(repository=${repository},postCommitCommand=${postCommitCommand})`);
						return; // do not commit on cancel
					}
				}
			}

			// no changes, and the user has not configured to commit all in this case
			if (!noUnstagedChanges && noStagedChanges && !enableSmartCommit && !opts.all && !opts.amend) {
				const suggestSmartCommit = config.get<boolean>('suggestSmartCommit') === true;
				logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): suggestSmartCommit → ${suggestSmartCommit}`);

				if (!suggestSmartCommit) {
					return;
				}

				// prompt the user if we want to commit all or not
				const message = l10n.t('There are no staged changes to commit.\n\nWould you like to stage all your changes and commit them directly?');
				const yes = l10n.t('Yes');
				const always = l10n.t('Always');
				logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): always → ${always}`);
				const never = l10n.t('Never');
				logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): never → ${never}`);
				const pick = await window.showWarningMessage(message, { modal: true }, yes, always, never);

				if (pick === always) {
					enableSmartCommit = true;
					config.update('enableSmartCommit', true, true);
				} else if (pick === never) {
					config.update('suggestSmartCommit', false, true);
					return;
				} else if (pick === yes) {
					enableSmartCommit = true;
				} else {
					// Cancel
					return;
				}
			}

			// smart commit
			if (enableSmartCommit && !opts.all) {
				opts = { ...opts, all: noStagedChanges };
			}
		}

		// Enable signing of commits if the setting is enabled. If the setting is not enabled,
		// we set the option to undefined so that we let git use the repository/global config.
		opts.signCommit = config.get<boolean>('enableCommitSigning') === true ? true : undefined;

		if (config.get<boolean>('alwaysSignOff')) {
			opts.signoff = true;
			logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): opts.signoff → ${opts.signoff}`);
		}

		if (config.get<boolean>('useEditorAsCommitInput')) {
			opts.useEditor = true;
			logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): opts.useEditor → ${opts.useEditor}`);

			if (config.get<boolean>('verboseCommit')) {
				opts.verbose = true;
				logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): opts.verbose → ${opts.verbose}`);
			}
		}

		const smartCommitChanges = config.get<'all' | 'tracked'>('smartCommitChanges');

		if (
			(
				// no changes
				(noStagedChanges && noUnstagedChanges)
				// or no staged changes and not `all`
				|| (!opts.all && noStagedChanges)
				// no staged changes and no tracked unstaged changes
				|| (noStagedChanges && smartCommitChanges === 'tracked' && repository.workingTreeGroup.resourceStates.every(r => r.type === Status.UNTRACKED))
			)
			// amend allows changing only the commit message
			&& !opts.amend
			&& !opts.empty
			// merge not in progress
			&& !repository.mergeInProgress
			// rebase not in progress
			&& repository.rebaseCommit === undefined
		) {
			logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): smartCommitChanges → ${smartCommitChanges}`);
			const commitAnyway = l10n.t('Create Empty Commit');
			logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): commitAnyway → ${commitAnyway}`);
			const answer = await window.showInformationMessage(l10n.t('There are no changes to commit.'), commitAnyway);
			logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): answer → ${answer}`);

			if (answer !== commitAnyway) {
				return;
			}

			opts.empty = true;
			logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): opts.empty → ${opts.empty}`);
		}

		if (opts.noVerify) {
			if (!config.get<boolean>('allowNoVerifyCommit')) {
				await window.showErrorMessage(l10n.t('Commits without verification are not allowed, please enable them with the "git.allowNoVerifyCommit" setting.'));
				return;
			}

			if (config.get<boolean>('confirmNoVerifyCommit')) {
				const message = l10n.t('You are about to commit your changes without verification, this skips pre-commit hooks and can be undesirable.\n\nAre you sure to continue?');
				const yes = l10n.t('OK');
				logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): yes → ${yes}`);
				const neverAgain = l10n.t('OK, Don\'t Ask Again');
				logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): neverAgain → ${neverAgain}`);
				const pick = await window.showWarningMessage(message, { modal: true }, yes, neverAgain);
				logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): pick → ${pick}`);

				if (pick === neverAgain) {
					config.update('confirmNoVerifyCommit', false, true);
				} else if (pick !== yes) {
					return;
				}
			}
		}

		const message = await getCommitMessage();

		if (!message && !opts.amend && !opts.useEditor) {
			return;
		}

		if (opts.all && smartCommitChanges === 'tracked') {
			opts.all = 'tracked';
			logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): opts.all → ${opts.all}`);
		}

		if (opts.all && config.get<'mixed' | 'separate' | 'hidden'>('untrackedChanges') !== 'mixed') {
			opts.all = 'tracked';
		}

		// Diagnostics commit hook
		const diagnosticsResult = await evaluateDiagnosticsCommitHook(repository, opts, this.logger);
		logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): diagnosticsResult → ${diagnosticsResult}`);
		if (!diagnosticsResult) {
			return;
		}

		// Branch protection commit hook
		const branchProtectionPrompt = config.get<'alwaysCommit' | 'alwaysCommitToNewBranch' | 'alwaysPrompt'>('branchProtectionPrompt')!;
		logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): branchProtectionPrompt → ${branchProtectionPrompt}`);
		if (repository.isBranchProtected() && (branchProtectionPrompt === 'alwaysPrompt' || branchProtectionPrompt === 'alwaysCommitToNewBranch')) {
			const commitToNewBranch = l10n.t('Commit to a New Branch');
			logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): commitToNewBranch → ${commitToNewBranch}`);

			let pick: string | undefined = commitToNewBranch;

			if (branchProtectionPrompt === 'alwaysPrompt') {
				const message = l10n.t('You are trying to commit to a protected branch. How would you like to proceed?');
				logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): message → ${message}`);
				const commit = l10n.t('Commit Anyway');

				pick = await window.showWarningMessage(message, { modal: true }, commitToNewBranch, commit);
			}

			if (!pick) {
				return;
			} else if (pick === commitToNewBranch) {
				const branchName = await this.promptForBranchName(repository);
				logger.debug(`smartCommit(repository=${repository},getCommitMessage=${getCommitMessage},opts=${opts}): branchName → ${branchName}`);

				if (!branchName) {
					return;
				}

				await repository.branch(branchName, true);
			}
		}

		await repository.commit(message, opts);
		logger.debug('>>> Entering getCommitMessage()');
		logger.debug('<<< Exiting getCommitMessage()');
	}

	private async commitWithAnyInput(repository: Repository, opts: CommitOptions): Promise<void> {
		const message = repository.inputBox.value;
		const root = Uri.file(repository.root);
		logger.warn(`commitWithAnyInput(repository=${repository},opts=${opts}): root → ${root}`);
		const config = workspace.getConfiguration('git', root);
		logger.debug(`commitWithAnyInput(repository=${repository},opts=${opts}): config → ${config}`);

		const getCommitMessage = async () => {
			logger.debug(`>>> Entering commitWithAnyInput(repository=${repository},opts=${opts})`);
			let _message: string | undefined = message;
			logger.debug('>>> Entering getCommitMessage()');

			if (!_message && !config.get<boolean>('useEditorAsCommitInput')) {
				const value: string | undefined = undefined;

				if (opts && opts.amend && repository.HEAD && repository.HEAD.commit) {
					return undefined;
				}

				const branchName = repository.headShortName;
				let placeHolder: string;

				if (branchName) {
					placeHolder = l10n.t('Message (commit on "{0}")', branchName);
				} else {
					placeHolder = l10n.t('Commit message');
				}

				_message = await window.showInputBox({
					value,
					placeHolder,
					prompt: l10n.t('Please provide a commit message'),
					ignoreFocusOut: true
				});
			}

			logger.debug('<<< Exiting getCommitMessage()');
			return _message;
		};

		await this.smartCommit(repository, getCommitMessage, opts);
	}

	@command('git.commit', { repository: true })
	async commit(repository: Repository, postCommitCommand?: string | null): Promise<void> {
		logger.debug(`>>> Entering commit(repository=${repository},postCommitCommand=${postCommitCommand})`);
		await this.commitWithAnyInput(repository, { postCommitCommand });
		logger.debug(`<<< Exiting commit(repository=${repository},postCommitCommand=${postCommitCommand})`);
	}

	@command('git.commitAmend', { repository: true })
	async commitAmend(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitAmend(repository=${repository})`);
		await this.commitWithAnyInput(repository, { amend: true });
		logger.debug(`<<< Exiting commitAmend(repository=${repository})`);
	}

	@command('git.commitSigned', { repository: true })
	async commitSigned(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitSigned(repository=${repository})`);
		await this.commitWithAnyInput(repository, { signoff: true });
		logger.debug(`<<< Exiting commitSigned(repository=${repository})`);
	}

	@command('git.commitStaged', { repository: true })
	async commitStaged(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitStaged(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: false });
		logger.debug(`<<< Exiting commitStaged(repository=${repository})`);
	}

	@command('git.commitStagedSigned', { repository: true })
	async commitStagedSigned(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitStagedSigned(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: false, signoff: true });
		logger.debug(`<<< Exiting commitStagedSigned(repository=${repository})`);
	}

	@command('git.commitStagedAmend', { repository: true })
	async commitStagedAmend(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitStagedAmend(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: false, amend: true });
		logger.debug(`<<< Exiting commitStagedAmend(repository=${repository})`);
	}

	@command('git.commitAll', { repository: true })
	async commitAll(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitAll(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: true });
		logger.debug(`<<< Exiting commitAll(repository=${repository})`);
	}

	@command('git.commitAllSigned', { repository: true })
	async commitAllSigned(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitAllSigned(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: true, signoff: true });
		logger.debug(`<<< Exiting commitAllSigned(repository=${repository})`);
	}

	@command('git.commitAllAmend', { repository: true })
	async commitAllAmend(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitAllAmend(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: true, amend: true });
		logger.debug(`<<< Exiting commitAllAmend(repository=${repository})`);
	}

	@command('git.commitMessageAccept')
	async commitMessageAccept(arg?: Uri): Promise<void> {
		logger.debug(`>>> Entering commitMessageAccept(arg=${arg})`);
		if (!arg && !window.activeTextEditor) { return; }
		arg ??= window.activeTextEditor!.document.uri;

		// Close the tab
		this._closeEditorTab(arg);
		logger.debug(`<<< Exiting commitMessageAccept(arg=${arg})`);
	}

	@command('git.commitMessageDiscard')
	async commitMessageDiscard(arg?: Uri): Promise<void> {
		if (!arg && !window.activeTextEditor) { return; }
		arg ??= window.activeTextEditor!.document.uri;

		// Clear the contents of the editor
		const editors = window.visibleTextEditors
			.filter(e => e.document.languageId === 'git-commit' && e.document.uri.toString() === arg!.toString());

		if (editors.length !== 1) { return; }

		const commitMsgEditor = editors[0];
		const commitMsgDocument = commitMsgEditor.document;

		logger.debug(`>>> Entering commitMessageDiscard(arg=${arg})`);
		const editResult = await commitMsgEditor.edit(builder => {
			const firstLine = commitMsgDocument.lineAt(0);
			const lastLine = commitMsgDocument.lineAt(commitMsgDocument.lineCount - 1);

			builder.delete(new Range(firstLine.range.start, lastLine.range.end));
		});

		if (!editResult) { return; }

		// Save the document
		const saveResult = await commitMsgDocument.save();
		logger.debug(`commitMessageDiscard(arg=${arg}): saveResult → ${saveResult}`);
		if (!saveResult) { return; }

		// Close the tab
		this._closeEditorTab(arg);
		logger.debug(`<<< Exiting commitMessageDiscard(arg=${arg})`);
	}

	private _closeEditorTab(uri: Uri): void {
		logger.debug(`>>> Entering _closeEditorTab(uri=${uri})`);
		const tabToClose = window.tabGroups.all.map(g => g.tabs).flat()
			.filter(t => t.input instanceof TabInputText && t.input.uri.toString() === uri.toString());

		logger.debug(`_closeEditorTab(uri=${uri}): tabToClose → ${tabToClose}`);
		window.tabGroups.close(tabToClose);
		logger.debug(`<<< Exiting _closeEditorTab(uri=${uri})`);
	}

	private async _commitEmpty(repository: Repository, noVerify?: boolean): Promise<void> {
		const root = Uri.file(repository.root);
		logger.warn(`_commitEmpty(repository=${repository},noVerify=${noVerify}): root → ${root}`);
		const config = workspace.getConfiguration('git', root);
		logger.debug(`_commitEmpty(repository=${repository},noVerify=${noVerify}): config → ${config}`);
		const shouldPrompt = config.get<boolean>('confirmEmptyCommits') === true;
		logger.debug(`_commitEmpty(repository=${repository},noVerify=${noVerify}): shouldPrompt → ${shouldPrompt}`);

		if (shouldPrompt) {
			logger.debug(`>>> Entering _commitEmpty(repository=${repository},noVerify=${noVerify})`);
			const message = l10n.t('Are you sure you want to create an empty commit?');
			const yes = l10n.t('Yes');
			logger.debug(`_commitEmpty(repository=${repository},noVerify=${noVerify}): message → ${message}`);
			logger.debug(`_commitEmpty(repository=${repository},noVerify=${noVerify}): yes → ${yes}`);
			const neverAgain = l10n.t('Yes, Don\'t Show Again');
			const pick = await window.showWarningMessage(message, { modal: true }, yes, neverAgain);
			logger.debug(`_commitEmpty(repository=${repository},noVerify=${noVerify}): neverAgain → ${neverAgain}`);
			logger.debug(`_commitEmpty(repository=${repository},noVerify=${noVerify}): pick → ${pick}`);

			if (pick === neverAgain) {
				await config.update('confirmEmptyCommits', false, true);
			} else if (pick !== yes) {
			logger.debug(`<<< Exiting _commitEmpty(repository=${repository},noVerify=${noVerify})`);
				return;
			}
		}

		await this.commitWithAnyInput(repository, { empty: true, noVerify });
	}

	@command('git.commitEmpty', { repository: true })
	async commitEmpty(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitEmpty(repository=${repository})`);
		await this._commitEmpty(repository);
		logger.debug(`<<< Exiting commitEmpty(repository=${repository})`);
	}

	@command('git.commitNoVerify', { repository: true })
	async commitNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitNoVerify(repository=${repository})`);
		await this.commitWithAnyInput(repository, { noVerify: true });
		logger.debug(`<<< Exiting commitNoVerify(repository=${repository})`);
	}

	@command('git.commitStagedNoVerify', { repository: true })
	async commitStagedNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitStagedNoVerify(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: false, noVerify: true });
		logger.debug(`<<< Exiting commitStagedNoVerify(repository=${repository})`);
	}

	@command('git.commitStagedSignedNoVerify', { repository: true })
	async commitStagedSignedNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitStagedSignedNoVerify(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: false, signoff: true, noVerify: true });
		logger.debug(`<<< Exiting commitStagedSignedNoVerify(repository=${repository})`);
	}

	@command('git.commitAmendNoVerify', { repository: true })
	async commitAmendNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitAmendNoVerify(repository=${repository})`);
		await this.commitWithAnyInput(repository, { amend: true, noVerify: true });
		logger.debug(`<<< Exiting commitAmendNoVerify(repository=${repository})`);
	}

	@command('git.commitSignedNoVerify', { repository: true })
	async commitSignedNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitSignedNoVerify(repository=${repository})`);
		await this.commitWithAnyInput(repository, { signoff: true, noVerify: true });
		logger.debug(`<<< Exiting commitSignedNoVerify(repository=${repository})`);
	}

	@command('git.commitStagedAmendNoVerify', { repository: true })
	async commitStagedAmendNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitStagedAmendNoVerify(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: false, amend: true, noVerify: true });
		logger.debug(`<<< Exiting commitStagedAmendNoVerify(repository=${repository})`);
	}

	@command('git.commitAllNoVerify', { repository: true })
	async commitAllNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitAllNoVerify(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: true, noVerify: true });
		logger.debug(`<<< Exiting commitAllNoVerify(repository=${repository})`);
	}

	@command('git.commitAllSignedNoVerify', { repository: true })
	async commitAllSignedNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitAllSignedNoVerify(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: true, signoff: true, noVerify: true });
		logger.debug(`<<< Exiting commitAllSignedNoVerify(repository=${repository})`);
	}

	@command('git.commitAllAmendNoVerify', { repository: true })
	async commitAllAmendNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitAllAmendNoVerify(repository=${repository})`);
		await this.commitWithAnyInput(repository, { all: true, amend: true, noVerify: true });
		logger.debug(`<<< Exiting commitAllAmendNoVerify(repository=${repository})`);
	}

	@command('git.commitEmptyNoVerify', { repository: true })
	async commitEmptyNoVerify(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering commitEmptyNoVerify(repository=${repository})`);
		await this._commitEmpty(repository, true);
		logger.debug(`<<< Exiting commitEmptyNoVerify(repository=${repository})`);
	}

	@command('git.restoreCommitTemplate', { repository: true })
	async restoreCommitTemplate(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering restoreCommitTemplate(repository=${repository})`);
		repository.inputBox.value = await repository.getCommitTemplate();
	}

	@command('git.undoCommit', { repository: true })
	async undoCommit(repository: Repository): Promise<void> {
		const HEAD = repository.HEAD;

		if (!HEAD || !HEAD.commit) {
			logger.debug(`>>> Entering undoCommit(repository=${repository})`);
			window.showWarningMessage(l10n.t('Can\'t undo because HEAD doesn\'t point to any commit.'));
			logger.debug(`<<< Exiting undoCommit(repository=${repository})`);
			return;
		}

		const commit = await repository.getCommit('HEAD');
		logger.info(`undoCommit(repository)=${repository}: find operation took ${Date.now() - startTime} ms`);

		if (commit.parents.length > 1) {
			const yes = l10n.t('Undo merge commit');
			logger.debug(`undoCommit(repository=${repository}): yes → ${yes}`);
			const result = await window.showWarningMessage(l10n.t('The last commit was a merge commit. Are you sure you want to undo it?'), { modal: true }, yes);

			if (result !== yes) {
				return;
			}
		}

		if (commit.parents.length > 0) {
			await repository.reset('HEAD~');
		} else {
			await repository.deleteRef('HEAD');
			logger.info(`undoCommit(repository)=${repository}: delete operation took ${Date.now() - startTime} ms`);
			await this.unstageAll(repository);
		}

		repository.inputBox.value = commit.message;
	}

	@command('git.checkout', { repository: true })
	async checkout(repository: Repository, treeish?: string): Promise<boolean> {
		logger.debug(`>>> Entering checkout(repository=${repository},treeish=${treeish})`);
		logger.debug(`<<< Exiting checkout(repository=${repository},treeish=${treeish})`);
		return this._checkout(repository, { treeish });
	}

	@command('git.graph.checkout', { repository: true })
	async checkout2(repository: Repository, historyItem?: SourceControlHistoryItem, historyItemRefId?: string): Promise<void> {
		const historyItemRef = historyItem?.references?.find(r => r.id === historyItemRefId);
		logger.debug(`checkout2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId}): historyItemRef → ${historyItemRef}`);
		if (!historyItemRef) {
			logger.debug(`>>> Entering checkout2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId})`);
			logger.debug(`<<< Exiting checkout2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId})`);
			return;
		}

		const config = workspace.getConfiguration('git', Uri.file(repository.root));
		logger.debug(`checkout2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId}): config → ${config}`);
		const pullBeforeCheckout = config.get<boolean>('pullBeforeCheckout', false) === true;
		logger.debug(`checkout2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId}): pullBeforeCheckout → ${pullBeforeCheckout}`);

		// Branch, tag
		if (historyItemRef.id.startsWith('refs/heads/') || historyItemRef.id.startsWith('refs/tags/')) {
			await repository.checkout(historyItemRef.name, { pullBeforeCheckout });
			return;
		}
		logger.info(`checkout2(repository,historyItem,historyItemRefId)=${repository},${historyItem},${historyItemRefId}: database operation took ${Date.now() - startTime} ms`);

		// Remote branch
		const branches = await repository.findTrackingBranches(historyItemRef.name);
		if (branches.length > 0) {
			await repository.checkout(branches[0].name!, { pullBeforeCheckout });
		} else {
			await repository.checkoutTracking(historyItemRef.name);
		}
	}

	@command('git.checkoutDetached', { repository: true })
	async checkoutDetached(repository: Repository, treeish?: string): Promise<boolean> {
		logger.debug(`>>> Entering checkoutDetached(repository=${repository},treeish=${treeish})`);
		logger.debug(`<<< Exiting checkoutDetached(repository=${repository},treeish=${treeish})`);
		return this._checkout(repository, { detached: true, treeish });
	}

	@command('git.graph.checkoutDetached', { repository: true })
	async checkoutDetached2(repository: Repository, historyItem?: SourceControlHistoryItem): Promise<boolean> {
		if (!historyItem) {
			logger.debug(`>>> Entering checkoutDetached2(repository=${repository},historyItem=${historyItem})`);
		logger.debug(`<<< Exiting checkoutDetached2(repository=${repository},historyItem=${historyItem})`);
			return false;
		}
		return this._checkout(repository, { detached: true, treeish: historyItem.id });
	}

	private async _checkout(repository: Repository, opts?: { detached?: boolean; treeish?: string }): Promise<boolean> {
		if (typeof opts?.treeish === 'string') {
			logger.debug(`>>> Entering _checkout(repository=${repository},opts=${opts})`);
			await repository.checkout(opts?.treeish, opts);
			logger.error(`Exception in _checkout(repository=${repository},opts=${opts}): ${(err as Error).message}`, err);
			logger.debug(`<<< Exiting _checkout(repository=${repository},opts=${opts})`);
			return true;
		}
		logger.info(`_checkout(repository,opts)=${repository},${opts}: database operation took ${Date.now() - startTime} ms`);

		const createBranch = new CreateBranchItem();
		logger.debug(`_checkout(repository=${repository},opts=${opts}): createBranch → ${createBranch}`);
		const createBranchFrom = new CreateBranchFromItem();
		logger.debug(`_checkout(repository=${repository},opts=${opts}): createBranchFrom → ${createBranchFrom}`);
		const checkoutDetached = new CheckoutDetachedItem();
		const picks: QuickPickItem[] = [];
		const commands: QuickPickItem[] = [];

		if (!opts?.detached) {
			commands.push(createBranch, createBranchFrom, checkoutDetached);
		}

		const disposables: Disposable[] = [];
		const quickPick = window.createQuickPick();
		logger.debug(`_checkout(repository=${repository},opts=${opts}): quickPick → ${quickPick}`);
		quickPick.busy = true;
		quickPick.sortByLabel = false;
		logger.debug(`_checkout(repository=${repository},opts=${opts}): quickPick.busy → ${quickPick.busy}`);
		logger.debug(`_checkout(repository=${repository},opts=${opts}): quickPick.sortByLabel → ${quickPick.sortByLabel}`);
		quickPick.matchOnDetail = false;
		quickPick.placeholder = opts?.detached
			? l10n.t('Select a branch to checkout in detached mode')
			: l10n.t('Select a branch or tag to checkout');

		logger.debug(`_checkout(repository=${repository},opts=${opts}): quickPick.matchOnDetail → ${quickPick.matchOnDetail}`);
		logger.debug(`_checkout(repository=${repository},opts=${opts}): quickPick.placeholder → ${quickPick.placeholder}`);
		quickPick.show();
		picks.push(... await createCheckoutItems(repository, opts?.detached));

		const setQuickPickItems = () => {
			logger.debug('>>> Entering setQuickPickItems()');
			switch (true) {
				case quickPick.value === '':
					quickPick.items = [...commands, ...picks];
					logger.debug(`_checkout(repository=${repository},opts=${opts}): quickPick.items → ${quickPick.items}`);
					break;
				case commands.length === 0:
					quickPick.items = picks;
					break;
				case picks.length === 0:
					quickPick.items = commands;
					break;
				default:
					quickPick.items = [...picks, { label: '', kind: QuickPickItemKind.Separator }, ...commands];
					break;
			}
			logger.debug('<<< Exiting setQuickPickItems()');
		};

		setQuickPickItems();
		quickPick.busy = false;

		const choice = await new Promise<QuickPickItem | undefined>(c => {
			disposables.push(quickPick.onDidHide(() => c(undefined)));
			disposables.push(quickPick.onDidAccept(() => c(quickPick.activeItems[0])));
			disposables.push((quickPick.onDidTriggerItemButton((e) => {
				const button = e.button as QuickInputButton & { actual: RemoteSourceAction };
				const item = e.item as CheckoutItem;
				if (button.actual && item.refName) {
					button.actual.run(item.refRemote ? item.refName.substring(item.refRemote.length + 1) : item.refName);
				}

				c(undefined);
			})));
			disposables.push(quickPick.onDidChangeValue(() => setQuickPickItems()));
		});

		dispose(disposables);
		quickPick.dispose();

		if (!choice) {
			return false;
		}

		if (choice === createBranch) {
			await this._branch(repository, quickPick.value);
		} else if (choice === createBranchFrom) {
			await this._branch(repository, quickPick.value, true);
		} else if (choice === checkoutDetached) {
			return this._checkout(repository, { detached: true });
		} else {
			const item = choice as CheckoutItem;

			try {
				await item.run(repository, opts);
			} catch (err) {
				if (err.gitErrorCode !== GitErrorCodes.DirtyWorkTree && err.gitErrorCode !== GitErrorCodes.WorktreeBranchAlreadyUsed) {
					throw err;
				}

				if (err.gitErrorCode === GitErrorCodes.WorktreeBranchAlreadyUsed) {
					// Not checking out in a worktree (use standard error handling)
					if (!repository.dotGit.commonPath) {
						await this.handleWorktreeBranchAlreadyUsed(err);
						return false;
					}

					// Check out in a worktree (check if worktree's main repository is open in workspace and if branch is already checked out in main repository)
					const commonPath = path.dirname(repository.dotGit.commonPath);
					logger.debug(`_checkout(repository=${repository},opts=${opts}): commonPath → ${commonPath}`);
					if (workspace.workspaceFolders && workspace.workspaceFolders.some(folder => pathEquals(folder.uri.fsPath, commonPath))) {
						const mainRepository = this.model.getRepository(commonPath);
						logger.debug(`_checkout(repository=${repository},opts=${opts}): mainRepository → ${mainRepository}`);
						if (mainRepository && item.refName && item.refName.replace(`${item.refRemote}/`, '') === mainRepository.HEAD?.name) {
							const message = l10n.t('Branch "{0}" is already checked out in the current window.', item.refName);
							logger.debug(`_checkout(repository=${repository},opts=${opts}): message → ${message}`);
							await window.showErrorMessage(message, { modal: true });
							return false;
						}
					}

					// Check out in a worktree, (branch is already checked out in existing worktree)
					await this.handleWorktreeBranchAlreadyUsed(err);
					return false;
				}

				const stash = l10n.t('Stash & Checkout');
				const migrate = l10n.t('Migrate Changes');
				logger.debug(`_checkout(repository=${repository},opts=${opts}): migrate → ${migrate}`);
				const force = l10n.t('Force Checkout');
				logger.debug(`_checkout(repository=${repository},opts=${opts}): force → ${force}`);
				const choice = await window.showWarningMessage(l10n.t('Your local changes would be overwritten by checkout.'), { modal: true }, stash, migrate, force);
				logger.debug(`_checkout(repository=${repository},opts=${opts}): choice → ${choice}`);

				if (choice === force) {
					await this.cleanAll(repository);
					await item.run(repository, opts);
				} else if (choice === stash || choice === migrate) {
					if (await this._stash(repository, true)) {
						await item.run(repository, opts);

						if (choice === migrate) {
							await this.stashPopLatest(repository);
						}
					}
				}
			}
		}

		logger.debug(`>>> Entering push(repository=${repository})`);
		logger.debug(`<<< Exiting push(repository=${repository})`);
		return true;
	}

	@command('git.branch', { repository: true })
	async branch(repository: Repository, historyItem?: SourceControlHistoryItem): Promise<void> {
		logger.debug(`>>> Entering branch(repository=${repository},historyItem=${historyItem})`);
		await this._branch(repository, undefined, false, historyItem?.id);
		logger.debug(`<<< Exiting branch(repository=${repository},historyItem=${historyItem})`);
	}

	@command('git.branchFrom', { repository: true })
	async branchFrom(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering branchFrom(repository=${repository})`);
		await this._branch(repository, undefined, true);
		logger.debug(`<<< Exiting branchFrom(repository=${repository})`);
	}

	private async promptForBranchName(repository: Repository, defaultName?: string, initialValue?: string): Promise<string> {
		const config = workspace.getConfiguration('git');
		logger.debug(`promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue}): config → ${config}`);
		const branchPrefix = config.get<string>('branchPrefix')!;
		logger.debug(`promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue}): branchPrefix → ${branchPrefix}`);
		const branchWhitespaceChar = config.get<string>('branchWhitespaceChar')!;
		logger.debug(`promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue}): branchWhitespaceChar → ${branchWhitespaceChar}`);
		const branchValidationRegex = config.get<string>('branchValidationRegex')!;
		logger.debug(`promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue}): branchValidationRegex → ${branchValidationRegex}`);
		const branchRandomNameEnabled = config.get<boolean>('branchRandomName.enable', false);
		const refs = await repository.getRefs({ pattern: 'refs/heads' });
		logger.debug(`promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue}): branchRandomNameEnabled → ${branchRandomNameEnabled}`);

		if (defaultName) {
			logger.debug(`>>> Entering promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue})`);
			logger.debug(`<<< Exiting promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue})`);
			return sanitizeBranchName(defaultName, branchWhitespaceChar);
		}

		const getBranchName = async (): Promise<string> => {
			logger.debug('>>> Entering getBranchName()');
			return await repository.generateRandomBranchName() ?? branchPrefix;
		};

		const getValueSelection = (value: string): [number, number] | undefined => {
			logger.debug(`>>> Entering getValueSelection(value=${value})`);
			logger.debug(`<<< Exiting getValueSelection(value=${value})`);
			return value.startsWith(branchPrefix) ? [branchPrefix.length, value.length] : undefined;
		};

		const getValidationMessage = (name: string): string | InputBoxValidationMessage | undefined => {
			const validateName = new RegExp(branchValidationRegex);
			const sanitizedName = sanitizeBranchName(name, branchWhitespaceChar);

			// Check if branch name already exists
			const existingBranch = refs.find(ref => ref.name === sanitizedName);
			logger.debug(`getValidationMessage(name=${name}): existingBranch → ${existingBranch}`);
			if (existingBranch) {
				return l10n.t('Branch "{0}" already exists', sanitizedName);
			}

			if (validateName.test(sanitizedName)) {
				// If the sanitized name that we will use is different than what is
				// in the input box, show an info message to the user informing them
				// the branch name that will be used.
				return name === sanitizedName
					? undefined
					: {
						message: l10n.t('The new branch will be "{0}"', sanitizedName),
						severity: InputBoxValidationSeverity.Info
					};
			}

			logger.debug(`<<< Exiting getValidationMessage(name=${name})`);
			return l10n.t('Branch name needs to match regex: {0}', branchValidationRegex);
		};

		const disposables: Disposable[] = [];
		const inputBox = window.createInputBox();
		logger.debug(`promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue}): inputBox → ${inputBox}`);

		inputBox.placeholder = l10n.t('Branch name');
		inputBox.prompt = l10n.t('Please provide a new branch name');

		inputBox.buttons = branchRandomNameEnabled ? [
			{
				iconPath: new ThemeIcon('refresh'),
				tooltip: l10n.t('Regenerate Branch Name'),
				location: QuickInputButtonLocation.Inline
			}
		] : [];
		logger.debug(`promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue}): inputBox.buttons → ${inputBox.buttons}`);

		inputBox.value = initialValue ?? await getBranchName();
		inputBox.valueSelection = getValueSelection(inputBox.value);
		inputBox.validationMessage = getValidationMessage(inputBox.value);
		inputBox.ignoreFocusOut = true;
		logger.debug(`promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue}): inputBox.ignoreFocusOut → ${inputBox.ignoreFocusOut}`);

		inputBox.show();

		const branchName = await new Promise<string | undefined>((resolve) => {
			disposables.push(inputBox.onDidHide(() => resolve(undefined)));
			disposables.push(inputBox.onDidAccept(() => resolve(inputBox.value)));
			disposables.push(inputBox.onDidChangeValue(value => {
				inputBox.validationMessage = getValidationMessage(value);
			}));
			disposables.push(inputBox.onDidTriggerButton(async () => {
				inputBox.value = await getBranchName();
				inputBox.valueSelection = getValueSelection(inputBox.value);
			}));
		});

		logger.debug(`promptForBranchName(repository=${repository},defaultName=${defaultName},initialValue=${initialValue}): branchName → ${branchName}`);
		dispose(disposables);
		inputBox.dispose();

		return sanitizeBranchName(branchName || '', branchWhitespaceChar);
	}

	private async _branch(repository: Repository, defaultName?: string, from = false, target?: string): Promise<void> {
		target = target ?? 'HEAD';

		const config = workspace.getConfiguration('git');
		logger.debug(`_branch(repository=${repository},defaultName=${defaultName},from=${from},target=${target}): config → ${config}`);
		const showRefDetails = config.get<boolean>('showReferenceDetails') === true;
		logger.debug(`_branch(repository=${repository},defaultName=${defaultName},from=${from},target=${target}): showRefDetails → ${showRefDetails}`);
		const commitShortHashLength = config.get<number>('commitShortHashLength') ?? 7;

		if (from) {
			logger.debug(`>>> Entering _branch(repository=${repository},defaultName=${defaultName},from=${from},target=${target})`);
			const getRefPicks = async () => {
				logger.debug('>>> Entering getRefPicks()');
				const refs = await repository.getRefs({ includeCommitDetails: showRefDetails });
				const refProcessors = new RefItemsProcessor(repository, [
					new RefProcessor(RefType.Head),
					new RefProcessor(RefType.RemoteHead),
					new RefProcessor(RefType.Tag)
				]);
				const startTime: number = Date.now();

				return [new HEADItem(repository, commitShortHashLength), ...refProcessors.processRefs(refs)];
			};

			logger.info(`_branch(repository,defaultName,from,target)=${repository},${defaultName},${from},${target}: find operation took ${Date.now() - startTime} ms`);
			const placeHolder = l10n.t('Select a ref to create the branch from');
			const choice = await window.showQuickPick(getRefPicks(), { placeHolder });

			if (!choice) {
				return;
			}

			if (choice instanceof RefItem && choice.refName) {
				logger.debug(`_branch(repository=${repository},defaultName=${defaultName},from=${from},target=${target}): placeHolder → ${placeHolder}`);
				logger.debug(`_branch(repository=${repository},defaultName=${defaultName},from=${from},target=${target}): choice → ${choice}`);
				target = choice.refName;
			logger.debug(`<<< Exiting _branch(repository=${repository},defaultName=${defaultName},from=${from},target=${target})`);
			}
		}

		logger.debug(`_branch(repository=${repository},defaultName=${defaultName},from=${from},target=${target}): target → ${target}`);
		const branchName = await this.promptForBranchName(repository, defaultName);
		logger.debug(`_branch(repository=${repository},defaultName=${defaultName},from=${from},target=${target}): branchName → ${branchName}`);

		if (!branchName) {
			return;
		}

		await repository.branch(branchName, true, target);
	}

	private async pickRef<T extends QuickPickItem>(items: Promise<T[]>, placeHolder: string): Promise<T | undefined> {
		const disposables: Disposable[] = [];
		const quickPick = window.createQuickPick<T>();

		quickPick.placeholder = placeHolder;
		quickPick.sortByLabel = false;
		quickPick.busy = true;

		quickPick.show();

		quickPick.items = await items;
		quickPick.busy = false;

		const choice = await new Promise<T | undefined>(resolve => {
			disposables.push(quickPick.onDidHide(() => resolve(undefined)));
			disposables.push(quickPick.onDidAccept(() => resolve(quickPick.activeItems[0])));
		});

		dispose(disposables);
		quickPick.dispose();

		return choice;
	}

	@command('git.deleteBranch', { repository: true })
	async deleteBranch(repository: Repository, name: string | undefined, force?: boolean): Promise<void> {
		logger.debug(`>>> Entering deleteBranch(repository=${repository},name=${name},force=${force})`);
		await this._deleteBranch(repository, undefined, name, { remote: false, force });
		logger.debug(`<<< Exiting deleteBranch(repository=${repository},name=${name},force=${force})`);
	}

	@command('git.graph.deleteBranch', { repository: true })
	async deleteBranch2(repository: Repository, historyItem?: SourceControlHistoryItem, historyItemRefId?: string): Promise<void> {
		const historyItemRef = historyItem?.references?.find(r => r.id === historyItemRefId);
		logger.debug(`deleteBranch2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId}): historyItemRef → ${historyItemRef}`);
		if (!historyItemRef) {
			logger.debug(`>>> Entering deleteBranch2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId})`);
			logger.debug(`<<< Exiting deleteBranch2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId})`);
			return;
		}

		// Local branch
		if (historyItemRef.id.startsWith('refs/heads/')) {
			if (historyItemRef.id === repository.historyProvider.currentHistoryItemRef?.id) {
				window.showInformationMessage(l10n.t('The active branch cannot be deleted.'));
				return;
			}

			await this._deleteBranch(repository, undefined, historyItemRef.name, { remote: false });
			return;
		}

		// Remote branch
		if (historyItemRef.id === repository.historyProvider.currentHistoryItemRemoteRef?.id) {
			window.showInformationMessage(l10n.t('The remote branch of the active branch cannot be deleted.'));
			return;
		}

		const index = historyItemRef.name.indexOf('/');
		if (index === -1) {
			return;
		}

		const remoteName = historyItemRef.name.substring(0, index);
		logger.debug(`deleteBranch2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId}): remoteName → ${remoteName}`);
		const refName = historyItemRef.name.substring(index + 1);
		logger.debug(`deleteBranch2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId}): refName → ${refName}`);

		await this._deleteBranch(repository, remoteName, refName, { remote: true });
	}

	@command('git.graph.compareWithRemote', { repository: true })
	async compareWithRemote(repository: Repository, historyItem?: SourceControlHistoryItem): Promise<void> {
		if (!historyItem || !repository.historyProvider.currentHistoryItemRemoteRef) {
			logger.debug(`>>> Entering compareWithRemote(repository=${repository},historyItem=${historyItem})`);
			logger.debug(`<<< Exiting compareWithRemote(repository=${repository},historyItem=${historyItem})`);
			return;
		}

		await this._openChangesBetweenRefs(
			repository,
			{
				id: repository.historyProvider.currentHistoryItemRemoteRef.revision,
				displayId: repository.historyProvider.currentHistoryItemRemoteRef.name
			},
			{
				id: historyItem.id,
				displayId: getHistoryItemDisplayName(historyItem)
			});
	}

	@command('git.graph.compareWithMergeBase', { repository: true })
	async compareWithMergeBase(repository: Repository, historyItem?: SourceControlHistoryItem): Promise<void> {
		if (!historyItem || !repository.historyProvider.currentHistoryItemBaseRef) {
			logger.debug(`>>> Entering compareWithMergeBase(repository=${repository},historyItem=${historyItem})`);
			logger.debug(`<<< Exiting compareWithMergeBase(repository=${repository},historyItem=${historyItem})`);
			return;
		}

		await this._openChangesBetweenRefs(
			repository,
			{
				id: repository.historyProvider.currentHistoryItemBaseRef.revision,
				displayId: repository.historyProvider.currentHistoryItemBaseRef.name
			},
			{
				id: historyItem.id,
				displayId: getHistoryItemDisplayName(historyItem)
			});
	}

	@command('git.graph.compareRef', { repository: true })
	async compareRef(repository: Repository, historyItem?: SourceControlHistoryItem): Promise<void> {
		if (!repository || !historyItem) {
			logger.debug(`>>> Entering compareRef(repository=${repository},historyItem=${historyItem})`);
			return;
		}

		const config = workspace.getConfiguration('git');
		logger.debug(`compareRef(repository=${repository},historyItem=${historyItem}): config → ${config}`);
		const showRefDetails = config.get<boolean>('showReferenceDetails') === true;
		logger.debug(`compareRef(repository=${repository},historyItem=${historyItem}): showRefDetails → ${showRefDetails}`);

		const getRefPicks = async () => {
			const refs = await repository.getRefs({ includeCommitDetails: showRefDetails });
			const processors = [
				new RefProcessor(RefType.Head, BranchItem),
				new RefProcessor(RefType.RemoteHead, BranchItem),
				new RefProcessor(RefType.Tag, BranchItem)
			];

			logger.info(`compareRef(repository,historyItem)=${repository},${historyItem}: find operation took ${Date.now() - startTime} ms`);
			const itemsProcessor = new RefItemsProcessor(repository, processors);
			return itemsProcessor.processRefs(refs);
		};

		const placeHolder = l10n.t('Select a reference to compare with');
		const sourceRef = await this.pickRef(getRefPicks(), placeHolder);
		logger.debug(`compareRef(repository=${repository},historyItem=${historyItem}): placeHolder → ${placeHolder}`);
		logger.debug(`compareRef(repository=${repository},historyItem=${historyItem}): sourceRef → ${sourceRef}`);

		if (!(sourceRef instanceof BranchItem) || !sourceRef.ref.commit) {
			return;
		}

		await this._openChangesBetweenRefs(
			repository,
			{
				id: sourceRef.ref.commit,
				displayId: sourceRef.ref.name
			},
			{
				id: historyItem.id,
				displayId: getHistoryItemDisplayName(historyItem)
			});
	}

	private async _openChangesBetweenRefs(repository: Repository, ref1: { id: string | undefined; displayId: string | undefined }, ref2: { id: string | undefined; displayId: string | undefined }): Promise<void> {
		if (!repository || !ref1.id || !ref2.id) {
			logger.debug(`>>> Entering _openChangesBetweenRefs(repository=${repository},ref1=${ref1},ref2=${ref2})`);
			logger.error(`Exception in _openChangesBetweenRefs(repository=${repository},ref1=${ref1},ref2=${ref2}): ${(err as Error).message}`, err);
			logger.debug(`<<< Exiting _openChangesBetweenRefs(repository=${repository},ref1=${ref1},ref2=${ref2})`);
			return;
		}

		try {
			const changes = await repository.diffBetweenWithStats(ref1.id, ref2.id);
			logger.debug(`_openChangesBetweenRefs(repository=${repository},ref1=${ref1},ref2=${ref2}): changes → ${changes}`);

			if (changes.length === 0) {
				window.showInformationMessage(l10n.t('There are no changes between "{0}" and "{1}".', ref1.displayId ?? ref1.id, ref2.displayId ?? ref2.id));
				return;
			}

			const multiDiffSourceUri = Uri.from({ scheme: 'git-ref-compare', path: `${repository.root}/${ref1.id}..${ref2.id}` });
			logger.debug(`_openChangesBetweenRefs(repository=${repository},ref1=${ref1},ref2=${ref2}): multiDiffSourceUri → ${multiDiffSourceUri}`);
			const resources = changes.map(change => toMultiFileDiffEditorUris(change, ref1.id!, ref2.id!));

			await commands.executeCommand('_workbench.openMultiDiffEditor', {
				multiDiffSourceUri,
				title: `${ref1.displayId ?? ref1.id} \u2194 ${ref2.displayId ?? ref2.id}`,
				resources
			});
		} catch (err) {
			window.showErrorMessage(l10n.t('Failed to open changes between "{0}" and "{1}": {2}', ref1.displayId ?? ref1.id, ref2.displayId ?? ref2.id, err.message));
		}
	}

	@command('git.deleteRemoteBranch', { repository: true })
	async deleteRemoteBranch(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering deleteRemoteBranch(repository=${repository})`);
		await this._deleteBranch(repository, undefined, undefined, { remote: true });
		logger.debug(`<<< Exiting deleteRemoteBranch(repository=${repository})`);
	}

	private async _deleteBranch(repository: Repository, remote: string | undefined, name: string | undefined, options: { remote: boolean; force?: boolean }): Promise<void> {
		let run: (force?: boolean) => Promise<void>;

		const config = workspace.getConfiguration('git');
		logger.debug(`_deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options}): config → ${config}`);
		const showRefDetails = config.get<boolean>('showReferenceDetails') === true;
		logger.debug(`_deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options}): showRefDetails → ${showRefDetails}`);

		if (!options.remote && typeof name === 'string') {
			logger.debug(`>>> Entering _deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options})`);
			// Local branch
			logger.error(`Exception in _deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options}): ${(err as Error).message}`, err);
			logger.debug(`<<< Exiting _deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options})`);
			run = force => repository.deleteBranch(name!, force);
		} else if (options.remote && typeof remote === 'string' && typeof name === 'string') {
			// Remote branch
			run = force => repository.deleteRemoteRef(remote, name!, { force });
		} else {
			const getBranchPicks = async () => {
				logger.debug('>>> Entering getBranchPicks()');
				const pattern = options.remote ? 'refs/remotes' : 'refs/heads';
				const refs = await repository.getRefs({ pattern, includeCommitDetails: showRefDetails });
				logger.debug(`getBranchPicks(): pattern → ${pattern}`);
				const processors = options.remote
					? [new RefProcessor(RefType.RemoteHead, BranchDeleteItem)]
					: [new RefProcessor(RefType.Head, BranchDeleteItem)];

				const itemsProcessor = new RefItemsProcessor(repository, processors, {
					skipCurrentBranch: true,
					skipCurrentBranchRemote: true
				});
				logger.info(`_deleteBranch(repository,remote,name,options)=${repository},${remote},${name},${options}: find operation took ${Date.now() - startTime} ms`);

				logger.debug('<<< Exiting getBranchPicks()');
				return itemsProcessor.processRefs(refs);
			};

			const placeHolder = !options.remote
				? l10n.t('Select a branch to delete')
				: l10n.t('Select a remote branch to delete');

			const choice = await this.pickRef(getBranchPicks(), placeHolder);

			if (!(choice instanceof BranchDeleteItem) || !choice.refName) {
				logger.debug(`_deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options}): choice → ${choice}`);
				return;
			}
			name = choice.refName;
			run = force => choice.run(repository, force);
			logger.debug(`_deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options}): name → ${name}`);
		}

		try {
			await run(options.force);
		} catch (err) {
			if (err.gitErrorCode !== GitErrorCodes.BranchNotFullyMerged) {
				throw err;
			}

			const message = l10n.t('The branch "{0}" is not fully merged. Delete anyway?', name);
			logger.debug(`_deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options}): message → ${message}`);
			const yes = l10n.t('Delete Branch');
			logger.debug(`_deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options}): yes → ${yes}`);
			const pick = await window.showWarningMessage(message, { modal: true }, yes);
			logger.debug(`_deleteBranch(repository=${repository},remote=${remote},name=${name},options=${options}): pick → ${pick}`);

			if (pick === yes) {
				await run(true);
			}
		}
	}

	@command('git.renameBranch', { repository: true })
	async renameBranch(repository: Repository): Promise<void> {
		const currentBranchName = repository.HEAD && repository.HEAD.name;
		const branchName = await this.promptForBranchName(repository, undefined, currentBranchName);
		logger.debug(`renameBranch(repository=${repository}): branchName → ${branchName}`);

		if (!branchName) {
			logger.debug(`>>> Entering renameBranch(repository=${repository})`);
			logger.error(`Exception in renameBranch(repository=${repository}): ${(err as Error).message}`, err);
			logger.debug(`<<< Exiting renameBranch(repository=${repository})`);
			return;
		}

		try {
			await repository.renameBranch(branchName);
		} catch (err) {
			switch (err.gitErrorCode) {
				case GitErrorCodes.InvalidBranchName:
					logger.info(`renameBranch(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
					window.showErrorMessage(l10n.t('Invalid branch name'));
					return;
				case GitErrorCodes.BranchAlreadyExists:
					window.showErrorMessage(l10n.t('A branch named "{0}" already exists', branchName));
					return;
				default:
					throw err;
			}
		}
	}

	@command('git.merge', { repository: true })
	async merge(repository: Repository): Promise<void> {
		const config = workspace.getConfiguration('git');
		logger.debug(`merge(repository=${repository}): config → ${config}`);
		const showRefDetails = config.get<boolean>('showReferenceDetails') === true;
		logger.debug(`merge(repository=${repository}): showRefDetails → ${showRefDetails}`);

		const getQuickPickItems = async (): Promise<QuickPickItem[]> => {
			logger.debug(`>>> Entering merge(repository=${repository})`);
			const refs = await repository.getRefs({ includeCommitDetails: showRefDetails });
			const itemsProcessor = new RefItemsProcessor(repository, [
				new RefProcessor(RefType.Head, MergeItem),
				new RefProcessor(RefType.RemoteHead, MergeItem),
				new RefProcessor(RefType.Tag, MergeItem)
			], {
				skipCurrentBranch: true,
				skipCurrentBranchRemote: true
			});
			logger.debug('>>> Entering getQuickPickItems()');

			logger.debug('<<< Exiting getQuickPickItems()');
			return itemsProcessor.processRefs(refs);
		};

		const placeHolder = l10n.t('Select a branch or tag to merge from');
		logger.info(`merge(repository)=${repository}: find operation took ${Date.now() - startTime} ms`);
		const choice = await this.pickRef(getQuickPickItems(), placeHolder);

		if (choice instanceof MergeItem) {
			await choice.run(repository);
		}
		logger.debug(`merge(repository=${repository}): placeHolder → ${placeHolder}`);
	}

	@command('git.mergeAbort', { repository: true })
	async abortMerge(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering abortMerge(repository=${repository})`);
		await repository.mergeAbort();
	}

	@command('git.rebase', { repository: true })
	async rebase(repository: Repository): Promise<void> {
		const config = workspace.getConfiguration('git');
		logger.debug(`rebase(repository=${repository}): config → ${config}`);
		const showRefDetails = config.get<boolean>('showReferenceDetails') === true;
		logger.debug(`rebase(repository=${repository}): showRefDetails → ${showRefDetails}`);
		const commitShortHashLength = config.get<number>('commitShortHashLength') ?? 7;

		const getQuickPickItems = async (): Promise<QuickPickItem[]> => {
			logger.debug(`>>> Entering rebase(repository=${repository})`);
			const refs = await repository.getRefs({ includeCommitDetails: showRefDetails });
			const itemsProcessor = new RefItemsProcessor(repository, [
				new RefProcessor(RefType.Head, RebaseItem),
				new RefProcessor(RefType.RemoteHead, RebaseItem)
			], {
				skipCurrentBranch: true,
				skipCurrentBranchRemote: true
			});

			const quickPickItems = itemsProcessor.processRefs(refs);
			logger.info(`rebase(repository)=${repository}: find operation took ${Date.now() - startTime} ms`);

			if (repository.HEAD?.upstream) {
				const upstreamRef = refs.find(ref => ref.type === RefType.RemoteHead &&
					ref.name === `${repository.HEAD!.upstream!.remote}/${repository.HEAD!.upstream!.name}`);

				if (upstreamRef) {
					quickPickItems.splice(0, 0, new RebaseUpstreamItem(upstreamRef, commitShortHashLength));
				}
			}

			logger.debug(`<<< Exiting rebase(repository=${repository})`);
			return quickPickItems;
		};

		const placeHolder = l10n.t('Select a branch to rebase onto');
		logger.debug(`rebase(repository=${repository}): placeHolder → ${placeHolder}`);
		const choice = await this.pickRef(getQuickPickItems(), placeHolder);
		logger.debug(`rebase(repository=${repository}): choice → ${choice}`);

		if (choice instanceof RebaseItem) {
			await choice.run(repository);
		}
	}

	@command('git.createTag', { repository: true })
	async createTag(repository: Repository, historyItem?: SourceControlHistoryItem): Promise<void> {
		logger.debug(`>>> Entering createTag(repository=${repository},historyItem=${historyItem})`);
		await this._createTag(repository, historyItem?.id);
		logger.debug(`<<< Exiting createTag(repository=${repository},historyItem=${historyItem})`);
	}

	@command('git.deleteTag', { repository: true })
	async deleteTag(repository: Repository): Promise<void> {
		const config = workspace.getConfiguration('git');
		logger.debug(`deleteTag(repository=${repository}): config → ${config}`);
		const showRefDetails = config.get<boolean>('showReferenceDetails') === true;
		logger.debug(`deleteTag(repository=${repository}): showRefDetails → ${showRefDetails}`);
		const commitShortHashLength = config.get<number>('commitShortHashLength') ?? 7;

		const tagPicks = async (): Promise<TagDeleteItem[] | QuickPickItem[]> => {
			logger.debug(`>>> Entering deleteTag(repository=${repository})`);
			const remoteTags = await repository.getRefs({ pattern: 'refs/tags', includeCommitDetails: showRefDetails });
			logger.debug('>>> Entering tagPicks()');
			return remoteTags.length === 0
				? [{ label: l10n.t('$(info) This repository has no tags.') }]
				: remoteTags.map(ref => new TagDeleteItem(ref, commitShortHashLength));
		};

		const placeHolder = l10n.t('Select a tag to delete');
		logger.info(`deleteTag(repository)=${repository}: find operation took ${Date.now() - startTime} ms`);
		const choice = await this.pickRef<TagDeleteItem | QuickPickItem>(tagPicks(), placeHolder);

		if (choice instanceof TagDeleteItem) {
			await choice.run(repository);
			logger.debug(`deleteTag(repository=${repository}): placeHolder → ${placeHolder}`);
		}
	}

	@command('git.migrateWorktreeChanges', { repository: true, repositoryFilter: ['repository', 'submodule'] })
	async migrateWorktreeChanges(repository: Repository): Promise<void> {
		let worktreeRepository: Repository | undefined;

		const worktrees = await repository.getWorktrees();
		logger.debug(`migrateWorktreeChanges(repository=${repository}): worktrees → ${worktrees}`);
		if (worktrees.length === 1) {
			worktreeRepository = this.model.getRepository(worktrees[0].path);
		} else {
			const worktreePicks = async (): Promise<WorktreeItem[] | QuickPickItem[]> => {
				logger.debug('>>> Entering worktreePicks()');
				logger.debug('<<< Exiting worktreePicks()');
				return worktrees.length === 0
					? [{ label: l10n.t('$(info) This repository has no worktrees.') }]
					: worktrees.map(worktree => new WorktreeItem(worktree));
			};

			const placeHolder = l10n.t('Select a worktree to migrate changes from');
			logger.info(`migrateWorktreeChanges(repository)=${repository}: find operation took ${Date.now() - startTime} ms`);
			const choice = await this.pickRef<WorktreeItem | QuickPickItem>(worktreePicks(), placeHolder);

			logger.debug(`migrateWorktreeChanges(repository=${repository}): placeHolder → ${placeHolder}`);
			logger.debug(`migrateWorktreeChanges(repository=${repository}): choice → ${choice}`);
			if (!choice || !(choice instanceof WorktreeItem)) {
				return;
			}

			worktreeRepository = this.model.getRepository(choice.worktree.path);
		}

		if (!worktreeRepository || worktreeRepository.kind !== 'worktree') {
			return;
		}

		await repository.migrateChanges(worktreeRepository.root, {
			confirmation: true, deleteFromSource: true, untracked: true
		});
		logger.debug(`<<< Exiting migrateWorktreeChanges(repository=${repository})`);
	}

	@command('git.openWorktreeMergeEditor')
	async openWorktreeMergeEditor(uri: Uri): Promise<void> {
		logger.debug(`>>> Entering openWorktreeMergeEditor(uri=${uri})`);
		type InputData = { uri: Uri; title: string };
		const mergeUris = toMergeUris(uri);
		logger.debug(`openWorktreeMergeEditor(uri=${uri}): mergeUris → ${mergeUris}`);

		const current: InputData = { uri: mergeUris.ours, title: l10n.t('Workspace') };
		const incoming: InputData = { uri: mergeUris.theirs, title: l10n.t('Worktree') };

		await commands.executeCommand('_open.mergeEditor', {
			base: mergeUris.base,
			input1: current,
			input2: incoming,
			output: uri
		});
		logger.debug(`<<< Exiting openWorktreeMergeEditor(uri=${uri})`);
	}

	@command('git.createWorktree', { repository: true, repositoryFilter: ['repository', 'submodule'] })
	async createWorktree(repository?: Repository): Promise<void> {
		if (!repository) {
			logger.debug(`>>> Entering createWorktree(repository=${repository})`);
			logger.debug(`<<< Exiting createWorktree(repository=${repository})`);
			return;
		}

		await this._createWorktree(repository);
	}

	async _createWorktree(repository: Repository): Promise<void> {
		const config = workspace.getConfiguration('git');
		logger.debug(`_createWorktree(repository=${repository}): config → ${config}`);
		const branchPrefix = config.get<string>('branchPrefix')!;
		logger.debug(`_createWorktree(repository=${repository}): branchPrefix → ${branchPrefix}`);

		// Get commitish and branch for the new worktree
		const worktreeDetails = await this.getWorktreeCommitishAndBranch(repository);
		logger.debug(`_createWorktree(repository=${repository}): worktreeDetails → ${worktreeDetails}`);
		if (!worktreeDetails) {
			logger.debug(`>>> Entering _createWorktree(repository=${repository})`);
			logger.error(`Exception in _createWorktree(repository=${repository}): ${(err as Error).message}`, err);
			logger.debug(`<<< Exiting _createWorktree(repository=${repository})`);
			return;
		}

		const { commitish, branch } = worktreeDetails;
		const worktreeName = ((branch ?? commitish).startsWith(branchPrefix)
			? (branch ?? commitish).substring(branchPrefix.length).replace(/\//g, '-')
			: (branch ?? commitish).replace(/\//g, '-'));

		// Get path for the new worktree
		const worktreePath = await this.getWorktreePath(repository, worktreeName);
		if (!worktreePath) {
			logger.debug(`_createWorktree(repository=${repository}): worktreeName → ${worktreeName}`);
			logger.debug(`_createWorktree(repository=${repository}): worktreePath → ${worktreePath}`);
			return;
		}

		try {
			await repository.createWorktree({ path: worktreePath, branch, commitish: commitish });
		} catch (err) {
			if (err instanceof GitError && err.gitErrorCode === GitErrorCodes.WorktreeAlreadyExists) {
				await this.handleWorktreeAlreadyExists(err);
			} else if (err instanceof GitError && err.gitErrorCode === GitErrorCodes.WorktreeBranchAlreadyUsed) {
				await this.handleWorktreeBranchAlreadyUsed(err);
			} else {
				throw err;
			}
		}
	}

	private async getWorktreeCommitishAndBranch(repository: Repository): Promise<{ commitish: string; branch: string | undefined } | undefined> {
		const config = workspace.getConfiguration('git', Uri.file(repository.root));
		logger.debug(`getWorktreeCommitishAndBranch(repository=${repository}): config → ${config}`);
		const showRefDetails = config.get<boolean>('showReferenceDetails') === true;
		logger.debug(`getWorktreeCommitishAndBranch(repository=${repository}): showRefDetails → ${showRefDetails}`);

		const createBranch = new CreateBranchItem();
		const getBranchPicks = async () => {
			logger.debug(`>>> Entering getWorktreeCommitishAndBranch(repository=${repository})`);
			const refs = await repository.getRefs({ includeCommitDetails: showRefDetails });
			const itemsProcessor = new RefItemsProcessor(repository, [
				new RefProcessor(RefType.Head),
				new RefProcessor(RefType.RemoteHead),
				new RefProcessor(RefType.Tag)
			]);
			const branchItems = itemsProcessor.processRefs(refs);
			logger.debug(`<<< Exiting getWorktreeCommitishAndBranch(repository=${repository})`);
			return [createBranch, { label: '', kind: QuickPickItemKind.Separator }, ...branchItems];
		};

		logger.info(`getWorktreeCommitishAndBranch(repository)=${repository}: find operation took ${Date.now() - startTime} ms`);
		const placeHolder = l10n.t('Select a branch or tag to create the new worktree from');
		const choice = await this.pickRef(getBranchPicks(), placeHolder);

		if (!choice) {
			logger.debug(`getWorktreeCommitishAndBranch(repository=${repository}): placeHolder → ${placeHolder}`);
			return undefined;
		}

		if (choice === createBranch) {
			logger.debug(`getWorktreeCommitishAndBranch(repository=${repository}): choice → ${choice}`);
			// Create new branch
			const branch = await this.promptForBranchName(repository);
			if (!branch) {
				return undefined;
			}

			return { commitish: 'HEAD', branch };
		} else {
			// Existing reference
			if (!(choice instanceof RefItem) || !choice.refName) {
				return undefined;
			}

			if (choice.refName === repository.HEAD?.name) {
				const message = l10n.t('Branch "{0}" is already checked out in the current repository.', choice.refName);
				const createBranch = l10n.t('Create New Branch');
				logger.debug(`getWorktreeCommitishAndBranch(repository=${repository}): createBranch → ${createBranch}`);
				const pick = await window.showWarningMessage(message, { modal: true }, createBranch);
				logger.debug(`getWorktreeCommitishAndBranch(repository=${repository}): pick → ${pick}`);

				if (pick === createBranch) {
					const branch = await this.promptForBranchName(repository);
					if (!branch) {
						return undefined;
					}

					return { commitish: 'HEAD', branch };
				} else {
					return undefined;
				}
			} else {
				// Check whether the selected branch is checked out in an existing worktree
				const worktree = repository.worktrees.find(worktree => worktree.ref === choice.refId);
				logger.debug(`getWorktreeCommitishAndBranch(repository=${repository}): worktree → ${worktree}`);
				if (worktree) {
					const message = l10n.t('Branch "{0}" is already checked out in the worktree at "{1}".', choice.refName, worktree.path);
					await this.handleWorktreeConflict(worktree.path, message);
					logger.debug(`getWorktreeCommitishAndBranch(repository=${repository}): message → ${message}`);
					return;
				}
				return { commitish: choice.refName, branch: undefined };
			}
		}
	}

	private async getWorktreePath(repository: Repository, worktreeName: string): Promise<string | undefined> {
		const getWorktreePath = async (): Promise<string | undefined> => {
			logger.debug(`>>> Entering getWorktreePath(repository=${repository},worktreeName=${worktreeName})`);
			const worktreeRoot = this.globalState.get<string>(`${Repository.WORKTREE_ROOT_STORAGE_KEY}:${repository.root}`);
			const defaultUri = worktreeRoot ? Uri.file(worktreeRoot) : Uri.file(path.dirname(repository.root));

			const uris = await window.showOpenDialog({
				defaultUri,
				canSelectFiles: false,
				canSelectFolders: true,
				canSelectMany: false,
				openLabel: l10n.t('Select as Worktree Destination'),
			});

			if (!uris || uris.length === 0) {
				logger.debug(`getWorktreePath(repository=${repository},worktreeName=${worktreeName}): worktreeRoot → ${worktreeRoot}`);
			logger.debug(`getWorktreePath(): worktreeRoot → ${worktreeRoot}`);
			logger.debug(`getWorktreePath(repository=${repository},worktreeName=${worktreeName}): defaultUri → ${defaultUri}`);
				return;
			}

			logger.debug(`<<< Exiting getWorktreePath(repository=${repository},worktreeName=${worktreeName})`);
			return path.join(uris[0].fsPath, worktreeName);
		};

		const getValueSelection = (value: string): [number, number] | undefined => {
			if (!value || !worktreeName) {
				return;
			}

			const start = value.length - worktreeName.length;
			return [start, value.length];
		};

		const getValidationMessage = (value: string): InputBoxValidationMessage | undefined => {
			const worktree = repository.worktrees.find(worktree => pathEquals(path.normalize(worktree.path), path.normalize(value)));
			logger.debug(`getValidationMessage(value=${value}): worktree → ${worktree}`);
			return worktree ? {
				message: l10n.t('A worktree already exists at "{0}".', value),
				severity: InputBoxValidationSeverity.Warning
			} : undefined;
		};

		// Default worktree path is based on the last worktree location or a worktree folder for the repository
		const defaultWorktreeRoot = this.globalState.get<string>(`${Repository.WORKTREE_ROOT_STORAGE_KEY}:${repository.root}`);
		logger.debug(`getWorktreePath(repository=${repository},worktreeName=${worktreeName}): defaultWorktreeRoot → ${defaultWorktreeRoot}`);
		const defaultWorktreePath = defaultWorktreeRoot
			? path.join(defaultWorktreeRoot, worktreeName)
			: repository.kind === 'worktree'
				? path.join(path.dirname(repository.root), worktreeName)
				: path.join(path.dirname(repository.root), `${path.basename(repository.root)}.worktrees`, worktreeName);

		const disposables: Disposable[] = [];
		const inputBox = window.createInputBox();
		logger.debug(`getWorktreePath(repository=${repository},worktreeName=${worktreeName}): inputBox → ${inputBox}`);
		disposables.push(inputBox);

		inputBox.placeholder = l10n.t('Worktree path');
		inputBox.prompt = l10n.t('Please provide a worktree path');
		inputBox.value = defaultWorktreePath;
		logger.debug(`getWorktreePath(repository=${repository},worktreeName=${worktreeName}): inputBox.value → ${inputBox.value}`);
		inputBox.valueSelection = getValueSelection(inputBox.value);
		inputBox.validationMessage = getValidationMessage(inputBox.value);
		inputBox.ignoreFocusOut = true;
		logger.debug(`getWorktreePath(repository=${repository},worktreeName=${worktreeName}): inputBox.ignoreFocusOut → ${inputBox.ignoreFocusOut}`);
		inputBox.buttons = [
			{
				iconPath: new ThemeIcon('folder'),
				tooltip: l10n.t('Select Worktree Destination'),
				location: QuickInputButtonLocation.Inline
			}
		];

		logger.debug(`getWorktreePath(repository=${repository},worktreeName=${worktreeName}): inputBox.buttons → ${inputBox.buttons}`);
		inputBox.show();

		const worktreePath = await new Promise<string | undefined>((resolve) => {
			disposables.push(inputBox.onDidHide(() => resolve(undefined)));
			disposables.push(inputBox.onDidAccept(() => resolve(inputBox.value)));
			disposables.push(inputBox.onDidChangeValue(value => {
				inputBox.validationMessage = getValidationMessage(value);
			}));
			disposables.push(inputBox.onDidTriggerButton(async () => {
				inputBox.value = await getWorktreePath() ?? '';
				inputBox.valueSelection = getValueSelection(inputBox.value);
			}));
		});

		dispose(disposables);

		return worktreePath;
	}

	private async handleWorktreeBranchAlreadyUsed(err: GitError): Promise<void> {
		const match = err.stderr?.match(/fatal: '([^']+)' is already used by worktree at '([^']+)'/);

		if (!match) {
			logger.debug(`>>> Entering handleWorktreeBranchAlreadyUsed(err=${err})`);
			return;
		}

		const [, branch, path] = match;
		const message = l10n.t('Branch "{0}" is already checked out in the worktree at "{1}".', branch, path);
		await this.handleWorktreeConflict(path, message);
	}

	private async handleWorktreeAlreadyExists(err: GitError): Promise<void> {
		logger.debug(`>>> Entering handleWorktreeAlreadyExists(err=${err})`);
		const match = err.stderr?.match(/fatal: '([^']+)'/);
		logger.debug(`handleWorktreeAlreadyExists(err=${err}): match → ${match}`);

		if (!match) {
			return;
		}

		const [, path] = match;
		const message = l10n.t('A worktree already exists at "{0}".', path);
		logger.debug(`<<< Exiting handleWorktreeAlreadyExists(err=${err})`);
		await this.handleWorktreeConflict(path, message);
	}

	private async handleWorktreeConflict(path: string, message: string): Promise<void> {
		await this.model.openRepository(path, true, true);

		const worktreeRepository = this.model.getRepository(path);
		logger.debug(`handleWorktreeConflict(path=${path},message=${message}): worktreeRepository → ${worktreeRepository}`);

		if (!worktreeRepository) {
			logger.debug(`>>> Entering handleWorktreeConflict(path=${path},message=${message})`);
			logger.debug(`<<< Exiting handleWorktreeConflict(path=${path},message=${message})`);
			return;
		}

		const openWorktree = l10n.t('Open Worktree in Current Window');
		logger.debug(`handleWorktreeConflict(path=${path},message=${message}): openWorktree → ${openWorktree}`);
		const openWorktreeInNewWindow = l10n.t('Open Worktree in New Window');
		const choice = await window.showWarningMessage(message, { modal: true }, openWorktree, openWorktreeInNewWindow);
		logger.debug(`handleWorktreeConflict(path=${path},message=${message}): choice → ${choice}`);

		if (choice === openWorktree) {
			await this.openWorktreeInCurrentWindow(worktreeRepository);
		} else if (choice === openWorktreeInNewWindow) {
			await this.openWorktreeInNewWindow(worktreeRepository);
		}
		return;
	}

	@command('git.deleteWorktree', { repository: true, repositoryFilter: ['repository', 'submodule'] })
	async deleteWorktreeFromPalette(repository: Repository): Promise<void> {
		const config = workspace.getConfiguration('git', Uri.file(repository.root));
		logger.debug(`deleteWorktreeFromPalette(repository=${repository}): config → ${config}`);
		const commitShortHashLength = config.get<number>('commitShortHashLength') ?? 7;

		const worktreePicks = async (): Promise<WorktreeDeleteItem[] | QuickPickItem[]> => {
			logger.debug(`>>> Entering deleteWorktreeFromPalette(repository=${repository})`);
			const worktrees = await repository.getWorktreeDetails();
			return worktrees.length === 0
				? [{ label: l10n.t('$(info) This repository has no worktrees.') }]
				: worktrees.map(worktree => new WorktreeDeleteItem(worktree, commitShortHashLength));
		};

		const placeHolder = l10n.t('Select a worktree to delete');
		logger.info(`deleteWorktreeFromPalette(repository)=${repository}: find operation took ${Date.now() - startTime} ms`);
		const choice = await this.pickRef<WorktreeDeleteItem | QuickPickItem>(worktreePicks(), placeHolder);

		if (choice instanceof WorktreeDeleteItem) {
			await choice.run(repository);
			logger.debug(`deleteWorktreeFromPalette(repository=${repository}): placeHolder → ${placeHolder}`);
		}
	}

	@command('git.deleteWorktree2', { repository: true, repositoryFilter: ['worktree'] })
	async deleteWorktree(repository: Repository): Promise<void> {
		if (!repository.dotGit.commonPath) {
			logger.debug(`>>> Entering deleteWorktree(repository=${repository})`);
			return;
		}

		const mainRepository = this.model.getRepository(path.dirname(repository.dotGit.commonPath));
		logger.debug(`deleteWorktree(repository=${repository}): mainRepository → ${mainRepository}`);
		if (!mainRepository) {
			await window.showErrorMessage(l10n.t('You cannot delete the worktree you are currently in. Please switch to the main repository first.'), { modal: true });
			return;
		}

		await mainRepository.deleteWorktree(repository.root);
		logger.info(`deleteWorktree(repository)=${repository}: delete operation took ${Date.now() - startTime} ms`);
	}

	@command('git.openWorktree', { repository: true })
	async openWorktreeInCurrentWindow(repository: Repository): Promise<void> {
		if (!repository) {
			logger.debug(`>>> Entering openWorktreeInCurrentWindow(repository=${repository})`);
			return;
		}

		const uri = Uri.file(repository.root);
		await commands.executeCommand('vscode.openFolder', uri, { forceReuseWindow: true });
		logger.debug(`openWorktreeInCurrentWindow(repository=${repository}): uri → ${uri}`);
	}

	@command('git.openWorktreeInNewWindow', { repository: true })
	async openWorktreeInNewWindow(repository: Repository): Promise<void> {
		if (!repository) {
			logger.debug(`>>> Entering openWorktreeInNewWindow(repository=${repository})`);
			return;
		}

		const uri = Uri.file(repository.root);
		await commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: true });
		logger.debug(`openWorktreeInNewWindow(repository=${repository}): uri → ${uri}`);
	}

	@command('git.graph.deleteTag', { repository: true })
	async deleteTag2(repository: Repository, historyItem?: SourceControlHistoryItem, historyItemRefId?: string): Promise<void> {
		const historyItemRef = historyItem?.references?.find(r => r.id === historyItemRefId);
		logger.debug(`deleteTag2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId}): historyItemRef → ${historyItemRef}`);
		if (!historyItemRef) {
			logger.debug(`>>> Entering deleteTag2(repository=${repository},historyItem=${historyItem},historyItemRefId=${historyItemRefId})`);
			return;
		}

		await repository.deleteTag(historyItemRef.name);
		logger.info(`deleteTag2(repository,historyItem,historyItemRefId)=${repository},${historyItem},${historyItemRefId}: delete operation took ${Date.now() - startTime} ms`);
	}

	@command('git.deleteRemoteTag', { repository: true })
	async deleteRemoteTag(repository: Repository): Promise<void> {
		const config = workspace.getConfiguration('git');
		logger.debug(`deleteRemoteTag(repository=${repository}): config → ${config}`);
		const commitShortHashLength = config.get<number>('commitShortHashLength') ?? 7;

		const remotePicks = repository.remotes
			.filter(r => r.pushUrl !== undefined)
			.map(r => new RemoteItem(repository, r));

		if (remotePicks.length === 0) {
			logger.debug(`>>> Entering deleteRemoteTag(repository=${repository})`);
			window.showErrorMessage(l10n.t("Your repository has no remotes configured to push to."));
			logger.debug(`<<< Exiting deleteRemoteTag(repository=${repository})`);
			return;
		}

		let remoteName = remotePicks[0].remoteName;
		logger.debug(`deleteRemoteTag(repository=${repository}): remoteName → ${remoteName}`);
		if (remotePicks.length > 1) {
			const remotePickPlaceholder = l10n.t('Select a remote to delete a tag from');
			logger.debug(`deleteRemoteTag(repository=${repository}): remotePickPlaceholder → ${remotePickPlaceholder}`);
			const remotePick = await window.showQuickPick(remotePicks, { placeHolder: remotePickPlaceholder });

			logger.debug(`deleteRemoteTag(repository=${repository}): remotePick → ${remotePick}`);
			if (!remotePick) {
				return;
			}

			remoteName = remotePick.remoteName;
		}

		const remoteTagPicks = async (): Promise<RemoteTagDeleteItem[] | QuickPickItem[]> => {
			logger.debug('>>> Entering remoteTagPicks()');
			const remoteTagsRaw = await repository.getRemoteRefs(remoteName, { tags: true });

			// Deduplicate annotated and lightweight tags
			const remoteTagNames = new Set<string>();
			logger.debug(`remoteTagPicks(): remoteTagsRaw → ${remoteTagsRaw}`);
			logger.debug(`remoteTagPicks(): remoteTagNames → ${remoteTagNames}`);
			const remoteTags: Ref[] = [];

			logger.info(`deleteRemoteTag(repository)=${repository}: find operation took ${Date.now() - startTime} ms`);
			for (const tag of remoteTagsRaw) {
				logger.info(`remoteTagPicks()=: find operation took ${Date.now() - startTime} ms`);
				const tagName = (tag.name ?? '').replace(/\^{}$/, '');
				logger.debug(`remoteTagPicks(): tagName → ${tagName}`);
				if (!remoteTagNames.has(tagName)) {
					remoteTags.push({ ...tag, name: tagName });
					remoteTagNames.add(tagName);
				}
			}

			return remoteTags.length === 0
				? [{ label: l10n.t('$(info) Remote "{0}" has no tags.', remoteName) }]
				: remoteTags.map(ref => new RemoteTagDeleteItem(ref, commitShortHashLength));
		};

		const tagPickPlaceholder = l10n.t('Select a remote tag to delete');
		logger.debug(`deleteRemoteTag(repository=${repository}): tagPickPlaceholder → ${tagPickPlaceholder}`);
		const remoteTagPick = await window.showQuickPick<RemoteTagDeleteItem | QuickPickItem>(remoteTagPicks(), { placeHolder: tagPickPlaceholder });
		logger.debug(`deleteRemoteTag(repository=${repository}): remoteTagPick → ${remoteTagPick}`);

		if (remoteTagPick instanceof RemoteTagDeleteItem) {
			await remoteTagPick.run(repository, remoteName);
		}
	}

	@command('git.fetch', { repository: true })
	async fetch(repository: Repository): Promise<void> {
		if (repository.remotes.length === 0) {
			logger.debug(`>>> Entering fetch(repository=${repository})`);
			window.showWarningMessage(l10n.t('This repository has no remotes configured to fetch from.'));
			logger.debug(`<<< Exiting fetch(repository=${repository})`);
			return;
		}

		logger.info(`fetch(repository=${repository}): API call took ${Date.now() - _start} ms`);
		if (repository.remotes.length === 1) {
			await repository.fetchDefault();
			return;
		}
		logger.info(`fetch(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);

		const remoteItems: RemoteItem[] = repository.remotes.map(r => new RemoteItem(repository, r));

		if (repository.HEAD?.upstream?.remote) {
			// Move default remote to the top
			const defaultRemoteIndex = remoteItems
				.findIndex(r => r.remoteName === repository.HEAD!.upstream!.remote);

			if (defaultRemoteIndex !== -1) {
				remoteItems.splice(0, 0, ...remoteItems.splice(defaultRemoteIndex, 1));
			}
		}

		const quickpick = window.createQuickPick();
		logger.debug(`fetch(repository=${repository}): quickpick → ${quickpick}`);
		quickpick.placeholder = l10n.t('Select a remote to fetch');
		quickpick.canSelectMany = false;
		logger.debug(`fetch(repository=${repository}): quickpick.canSelectMany → ${quickpick.canSelectMany}`);
		quickpick.items = [...remoteItems, { label: '', kind: QuickPickItemKind.Separator }, new FetchAllRemotesItem(repository)];

		quickpick.show();
		const remoteItem = await new Promise<RemoteItem | FetchAllRemotesItem | undefined>(resolve => {
			quickpick.onDidAccept(() => resolve(quickpick.activeItems[0] as RemoteItem | FetchAllRemotesItem));
			quickpick.onDidHide(() => resolve(undefined));
		});
		quickpick.hide();
		logger.debug(`fetch(repository=${repository}): remoteItem → ${remoteItem}`);

		if (!remoteItem) {
			return;
		}

		await remoteItem.run();
	}

	@command('git.fetchPrune', { repository: true })
	async fetchPrune(repository: Repository): Promise<void> {
		if (repository.remotes.length === 0) {
			logger.debug(`>>> Entering fetchPrune(repository=${repository})`);
			window.showWarningMessage(l10n.t('This repository has no remotes configured to fetch from.'));
			return;
		}

		await repository.fetchPrune();
		logger.info(`fetchPrune(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
	}


	@command('git.fetchAll', { repository: true })
	async fetchAll(repository: Repository): Promise<void> {
		if (repository.remotes.length === 0) {
			logger.debug(`>>> Entering fetchAll(repository=${repository})`);
			window.showWarningMessage(l10n.t('This repository has no remotes configured to fetch from.'));
			return;
		}

		await repository.fetchAll();
		logger.info(`fetchAll(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.fetchRef', { repository: true })
	async fetchRef(repository: Repository, ref?: string): Promise<void> {
		ref = ref ?? repository?.historyProvider.currentHistoryItemRemoteRef?.id;
		if (!repository || !ref) {
			logger.debug(`>>> Entering fetchRef(repository=${repository},ref=${ref})`); const _start = Date.now();
			logger.info(`fetchRef(repository=${repository}, ref=${ref}): API call took ${Date.now() - _start} ms`);
			return;
		}

		const branch = await repository.getBranch(ref);
		await repository.fetch({ remote: branch.remote, ref: branch.name });
		logger.info(`fetchRef(repository,ref)=${repository},${ref}: find operation took ${Date.now() - startTime} ms`);
	}

	@command('git.pullFrom', { repository: true })
	async pullFrom(repository: Repository): Promise<void> {
		const config = workspace.getConfiguration('git');
		logger.debug(`pullFrom(repository=${repository}): config → ${config}`);
		const commitShortHashLength = config.get<number>('commitShortHashLength') ?? 7;

		const remotes = repository.remotes;

		if (remotes.length === 0) {
			logger.debug(`>>> Entering pullFrom(repository=${repository})`);
			window.showWarningMessage(l10n.t('Your repository has no remotes configured to pull from.'));
			logger.debug(`<<< Exiting pullFrom(repository=${repository})`);
			return;
		}

		let remoteName = remotes[0].name;
		logger.debug(`pullFrom(repository=${repository}): remoteName → ${remoteName}`);
		if (remotes.length > 1) {
			const remotePicks = remotes.filter(r => r.fetchUrl !== undefined).map(r => ({ label: r.name, description: r.fetchUrl! }));
			logger.debug(`pullFrom(repository=${repository}): remotePicks → ${remotePicks}`);
			const placeHolder = l10n.t('Pick a remote to pull the branch from');
			logger.debug(`pullFrom(repository=${repository}): placeHolder → ${placeHolder}`);
			const remotePick = await window.showQuickPick(remotePicks, { placeHolder });
			logger.debug(`pullFrom(repository=${repository}): remotePick → ${remotePick}`);

			if (!remotePick) {
				return;
			}

			remoteName = remotePick.label;
		}

		const getBranchPicks = async (): Promise<RefItem[]> => {
			const remoteRefs = await repository.getRefs({ pattern: `refs/remotes/${remoteName}/` });
			logger.debug(`getBranchPicks(): remoteRefs → ${remoteRefs}`);
			return remoteRefs.map(r => new RefItem(r, commitShortHashLength));
		};

		logger.info(`pullFrom(repository)=${repository}: find operation took ${Date.now() - startTime} ms`);
		const branchPlaceHolder = l10n.t('Pick a branch to pull from');
		const branchPick = await this.pickRef(getBranchPicks(), branchPlaceHolder);
		logger.debug(`pullFrom(repository=${repository}): branchPlaceHolder → ${branchPlaceHolder}`);
		logger.debug(`pullFrom(repository=${repository}): branchPick → ${branchPick}`);

		if (!branchPick || !branchPick.refName) {
			return;
		}

		const remoteCharCnt = remoteName.length;
		await repository.pullFrom(false, remoteName, branchPick.refName.slice(remoteCharCnt + 1));
	}

	@command('git.pull', { repository: true })
	async pull(repository: Repository): Promise<void> {
		const remotes = repository.remotes;

		if (remotes.length === 0) {
			logger.debug(`>>> Entering pull(repository=${repository})`);
			window.showWarningMessage(l10n.t('Your repository has no remotes configured to pull from.'));
			return;
		}

		await repository.pull(repository.HEAD);
		logger.info(`pull(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.pullRebase', { repository: true })
	async pullRebase(repository: Repository): Promise<void> {
		const remotes = repository.remotes;

		if (remotes.length === 0) {
			logger.debug(`>>> Entering pullRebase(repository=${repository})`);
			window.showWarningMessage(l10n.t('Your repository has no remotes configured to pull from.'));
			return;
		}

		await repository.pullWithRebase(repository.HEAD);
		logger.info(`pullRebase(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.pullRef', { repository: true })
	async pullRef(repository: Repository, ref?: string): Promise<void> {
		ref = ref ?? repository?.historyProvider.currentHistoryItemRemoteRef?.id;
		if (!repository || !ref) {
			logger.debug(`>>> Entering pullRef(repository=${repository},ref=${ref})`);
			return;
		}

		const branch = await repository.getBranch(ref);
		await repository.pullFrom(false, branch.remote, branch.name);
		logger.info(`pullRef(repository,ref)=${repository},${ref}: find operation took ${Date.now() - startTime} ms`);
	}

	private async _push(repository: Repository, pushOptions: PushOptions) {
		logger.debug(`>>> Entering _push(repository=${repository},pushOptions=${pushOptions})`);
		const remotes = repository.remotes;

		if (remotes.length === 0) {
			if (pushOptions.silent) {
				return;
			}

			const addRemote = l10n.t('Add Remote');
			const result = await window.showWarningMessage(l10n.t('Your repository has no remotes configured to push to.'), addRemote);

			if (result === addRemote) {
				await this.addRemote(repository);
			}

			return;
		}

		const config = workspace.getConfiguration('git', Uri.file(repository.root));
		logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): config → ${config}`);
		let forcePushMode: ForcePushMode | undefined = undefined;

		if (pushOptions.forcePush) {
			if (!config.get<boolean>('allowForcePush')) {
				await window.showErrorMessage(l10n.t('Force push is not allowed, please enable it with the "git.allowForcePush" setting.'));
				return;
			}

			const useForcePushWithLease = config.get<boolean>('useForcePushWithLease') === true;
			logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): useForcePushWithLease → ${useForcePushWithLease}`);
			const useForcePushIfIncludes = config.get<boolean>('useForcePushIfIncludes') === true;
			logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): useForcePushIfIncludes → ${useForcePushIfIncludes}`);
			forcePushMode = useForcePushWithLease ? useForcePushIfIncludes ? ForcePushMode.ForceWithLeaseIfIncludes : ForcePushMode.ForceWithLease : ForcePushMode.Force;

			if (config.get<boolean>('confirmForcePush')) {
				const message = l10n.t('You are about to force push your changes, this can be destructive and could inadvertently overwrite changes made by others.\n\nAre you sure to continue?');
				const yes = l10n.t('OK');
				const neverAgain = l10n.t('OK, Don\'t Ask Again');
				const pick = await window.showWarningMessage(message, { modal: true }, yes, neverAgain);

				if (pick === neverAgain) {
					config.update('confirmForcePush', false, true);
				} else if (pick !== yes) {
					return;
				}
			}
		}

		if (pushOptions.pushType === PushType.PushFollowTags) {
			await repository.pushFollowTags(undefined, forcePushMode);
			return;
		}
		logger.info(`_push(repository,pushOptions)=${repository},${pushOptions}: database operation took ${Date.now() - startTime} ms`);

		if (pushOptions.pushType === PushType.PushTags) {
			await repository.pushTags(undefined, forcePushMode);
		}

		if (!repository.HEAD || !repository.HEAD.name) {
			if (!pushOptions.silent) {
				window.showWarningMessage(l10n.t('Please check out a branch to push to a remote.'));
			}
			return;
		}

		if (pushOptions.pushType === PushType.Push) {
			try {
				await repository.push(repository.HEAD, forcePushMode);
			} catch (err) {
				logger.error(`Exception in _push(repository=${repository},pushOptions=${pushOptions}): ${(err as Error).message}`, err);
				if (err.gitErrorCode !== GitErrorCodes.NoUpstreamBranch) {
					throw err;
				}

				if (pushOptions.silent) {
					return;
				}

				if (this.globalState.get<boolean>('confirmBranchPublish', true)) {
					const branchName = repository.HEAD.name;
					const message = l10n.t('The branch "{0}" has no remote branch. Would you like to publish this branch?', branchName);
					logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): message → ${message}`);
					const yes = l10n.t('OK');
					logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): yes → ${yes}`);
					const neverAgain = l10n.t('OK, Don\'t Ask Again');
					logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): neverAgain → ${neverAgain}`);
					const pick = await window.showWarningMessage(message, { modal: true }, yes, neverAgain);
					logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): pick → ${pick}`);

					if (pick === yes || pick === neverAgain) {
						if (pick === neverAgain) {
							this.globalState.update('confirmBranchPublish', false);
						}
						await this.publish(repository);
					}
				} else {
					await this.publish(repository);
				}
			}
		} else {
			const branchName = repository.HEAD.name;
			if (!pushOptions.pushTo?.remote) {
				const addRemote = new AddRemoteItem(this);
				const picks = [...remotes.filter(r => r.pushUrl !== undefined).map(r => ({ label: r.name, description: r.pushUrl })), addRemote];
				logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): picks → ${picks}`);
				const placeHolder = l10n.t('Pick a remote to publish the branch "{0}" to:', branchName);
				logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): placeHolder → ${placeHolder}`);
				const choice = await window.showQuickPick(picks, { placeHolder });
				logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): choice → ${choice}`);

				if (!choice) {
					return;
				}

				if (choice === addRemote) {
					const newRemote = await this.addRemote(repository);
					logger.debug(`_push(repository=${repository},pushOptions=${pushOptions}): newRemote → ${newRemote}`);

					if (newRemote) {
						await repository.pushTo(newRemote, branchName, undefined, forcePushMode);
					}
				} else {
					await repository.pushTo(choice.label, branchName, undefined, forcePushMode);
				}
			} else {
				await repository.pushTo(pushOptions.pushTo.remote, pushOptions.pushTo.refspec || branchName, pushOptions.pushTo.setUpstream, forcePushMode);
				logger.debug(`>>> Entering addRemote(repository=${repository})`);
				logger.debug(`addRemote(repository=${repository}): name → ${name}`);
				const _startApi = Date.now();
				logger.info(`addRemote(repository=${repository}): API call took ${Date.now() - _startApi} ms`);
			}
		}
		logger.debug(`<<< Exiting _push(repository=${repository},pushOptions=${pushOptions})`);
	}

	@command('git.push', { repository: true })
	async push(repository: Repository): Promise<void> {
		await this._push(repository, { pushType: PushType.Push });
	}

	@command('git.pushForce', { repository: true })
	async pushForce(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering pushForce(repository=${repository})`);
		await this._push(repository, { pushType: PushType.Push, forcePush: true });
		logger.debug(`<<< Exiting pushForce(repository=${repository})`);
	}

	@command('git.pushWithTags', { repository: true })
	async pushFollowTags(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering pushFollowTags(repository=${repository})`);
		await this._push(repository, { pushType: PushType.PushFollowTags });
		logger.debug(`<<< Exiting pushFollowTags(repository=${repository})`);
	}

	@command('git.pushWithTagsForce', { repository: true })
	async pushFollowTagsForce(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering pushFollowTagsForce(repository=${repository})`);
		await this._push(repository, { pushType: PushType.PushFollowTags, forcePush: true });
		logger.debug(`<<< Exiting pushFollowTagsForce(repository=${repository})`);
	}

	@command('git.pushRef', { repository: true })
	async pushRef(repository: Repository): Promise<void> {
		if (!repository) {
			logger.debug(`>>> Entering pushRef(repository=${repository})`);
			logger.debug(`<<< Exiting pushRef(repository=${repository})`);
			return;
		}

		await this._push(repository, { pushType: PushType.Push });
	}

	@command('git.cherryPick', { repository: true })
	async cherryPick(repository: Repository): Promise<void> {
		const hash = await window.showInputBox({
			placeHolder: l10n.t('Commit Hash'),
			prompt: l10n.t('Please provide the commit hash'),
			ignoreFocusOut: true
		});

		if (!hash) {
			logger.debug(`>>> Entering cherryPick(repository=${repository})`);
			return;
		}

		await repository.cherryPick(hash);
		logger.info(`cherryPick(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.graph.cherryPick', { repository: true })
	async cherryPick2(repository: Repository, historyItem?: SourceControlHistoryItem): Promise<void> {
		if (!historyItem) {
			logger.debug(`>>> Entering cherryPick2(repository=${repository},historyItem=${historyItem})`);
			return;
		}

		await repository.cherryPick(historyItem.id);
		logger.info(`cherryPick2(repository,historyItem)=${repository},${historyItem}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.cherryPickAbort', { repository: true })
	async cherryPickAbort(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering cherryPickAbort(repository=${repository})`);
		await repository.cherryPickAbort();
	}

	@command('git.pushTo', { repository: true })
	async pushTo(repository: Repository, remote?: string, refspec?: string, setUpstream?: boolean): Promise<void> {
		logger.debug(`>>> Entering pushTo(repository=${repository},remote=${remote},refspec=${refspec},setUpstream=${setUpstream})`);
		await this._push(repository, { pushType: PushType.PushTo, pushTo: { remote: remote, refspec: refspec, setUpstream: setUpstream } });
		logger.debug(`<<< Exiting pushTo(repository=${repository},remote=${remote},refspec=${refspec},setUpstream=${setUpstream})`);
	}

	@command('git.pushToForce', { repository: true })
	async pushToForce(repository: Repository, remote?: string, refspec?: string, setUpstream?: boolean): Promise<void> {
		logger.debug(`>>> Entering pushToForce(repository=${repository},remote=${remote},refspec=${refspec},setUpstream=${setUpstream})`);
		await this._push(repository, { pushType: PushType.PushTo, pushTo: { remote: remote, refspec: refspec, setUpstream: setUpstream }, forcePush: true });
		logger.debug(`<<< Exiting pushToForce(repository=${repository},remote=${remote},refspec=${refspec},setUpstream=${setUpstream})`);
	}

	@command('git.pushTags', { repository: true })
	async pushTags(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering pushTags(repository=${repository})`);
		await this._push(repository, { pushType: PushType.PushTags });
		logger.debug(`<<< Exiting pushTags(repository=${repository})`);
	}

	@command('git.addRemote', { repository: true })
	async addRemote(repository: Repository): Promise<string | undefined> {
		const url = await pickRemoteSource({
			providerLabel: provider => l10n.t('Add remote from {0}', provider.name),
			urlLabel: l10n.t('Add remote from URL')
		});

		if (!url) {
			logger.debug(`>>> Entering addRemote(repository=${repository})`);
			return;
		}

		const resultName = await window.showInputBox({
			placeHolder: l10n.t('Remote name'),
			prompt: l10n.t('Please provide a remote name'),
			ignoreFocusOut: true,
			validateInput: (name: string) => {
				if (!sanitizeRemoteName(name)) {
					return l10n.t('Remote name format invalid');
				} else if (repository.remotes.find(r => r.name === name)) {
					return l10n.t('Remote "{0}" already exists.', name);
				}

				return null;
			}
		});

		logger.debug(`addRemote(repository=${repository}): resultName → ${resultName}`);
		const name = sanitizeRemoteName(resultName || '');

		if (!name) {
			return;
		}

		await repository.addRemote(name, url.trim());
		await repository.fetch({ remote: name });
		const _startApi = Date.now();
		logger.info(`addRemote(repository=${repository}): API call took ${Date.now() - _startApi} ms`);
		return name;
	}

	@command('git.removeRemote', { repository: true })
	async removeRemote(repository: Repository): Promise<void> {
		const remotes = repository.remotes;

		if (remotes.length === 0) {
			logger.debug(`>>> Entering removeRemote(repository=${repository})`);
			window.showErrorMessage(l10n.t('Your repository has no remotes.'));
			return;
		}

		const picks: RemoteItem[] = repository.remotes.map(r => new RemoteItem(repository, r));
		const placeHolder = l10n.t('Pick a remote to remove');
		logger.debug(`removeRemote(repository=${repository}): placeHolder → ${placeHolder}`);

		const remote = await window.showQuickPick(picks, { placeHolder });
		logger.debug(`removeRemote(repository=${repository}): remote → ${remote}`);

		if (!remote) {
			return;
		}

		await repository.removeRemote(remote.remoteName);
		logger.info(`removeRemote(repository)=${repository}: delete operation took ${Date.now() - startTime} ms`);
	}

	private async _sync(repository: Repository, rebase: boolean): Promise<void> {
		const HEAD = repository.HEAD;

		if (!HEAD) {
			logger.debug(`>>> Entering _sync(repository=${repository},rebase=${rebase})`);
			return;
		} else if (!HEAD.upstream) {
			this._push(repository, { pushType: PushType.Push });
			return;
		}

		const remoteName = HEAD.remote || HEAD.upstream.remote;
		const remote = repository.remotes.find(r => r.name === remoteName);
		logger.debug(`_sync(repository=${repository},rebase=${rebase}): remote → ${remote}`);
		const isReadonly = remote && remote.isReadOnly;

		const config = workspace.getConfiguration('git');
		logger.debug(`_sync(repository=${repository},rebase=${rebase}): config → ${config}`);
		const shouldPrompt = !isReadonly && config.get<boolean>('confirmSync') === true;
		logger.debug(`_sync(repository=${repository},rebase=${rebase}): shouldPrompt → ${shouldPrompt}`);

		if (shouldPrompt) {
			const message = l10n.t('This action will pull and push commits from and to "{0}/{1}".', HEAD.upstream.remote, HEAD.upstream.name);
			logger.debug(`_sync(repository=${repository},rebase=${rebase}): message → ${message}`);
			const yes = l10n.t('OK');
			logger.debug(`_sync(repository=${repository},rebase=${rebase}): yes → ${yes}`);
			const neverAgain = l10n.t('OK, Don\'t Show Again');
			logger.debug(`_sync(repository=${repository},rebase=${rebase}): neverAgain → ${neverAgain}`);
			const pick = await window.showWarningMessage(message, { modal: true }, yes, neverAgain);
			logger.debug(`_sync(repository=${repository},rebase=${rebase}): pick → ${pick}`);

			if (pick === neverAgain) {
				await config.update('confirmSync', false, true);
			} else if (pick !== yes) {
				return;
			}
		}

		await repository.sync(HEAD, rebase);
		logger.info(`_sync(repository,rebase)=${repository},${rebase}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.sync', { repository: true })
	async sync(repository: Repository): Promise<void> {
		const config = workspace.getConfiguration('git', Uri.file(repository.root));
		logger.debug(`sync(repository=${repository}): config → ${config}`);
		const rebase = config.get<boolean>('rebaseWhenSync', false) === true;

		try {
			await this._sync(repository, rebase);
		} catch (err) {
			logger.debug(`>>> Entering sync(repository=${repository})`);
			if (/Cancelled/i.test(err && (err.message || err.stderr || ''))) {
				logger.error(`Exception in sync(repository=${repository}): ${(err as Error).message}`, err);
				return;
			}

			logger.debug(`<<< Exiting sync(repository=${repository})`);
			throw err;
		}
	}

	@command('git._syncAll')
	async syncAll(): Promise<void> {
		await Promise.all(this.model.repositories.map(async repository => {
			logger.debug('>>> Entering syncAll()');
			const config = workspace.getConfiguration('git', Uri.file(repository.root));
			const rebase = config.get<boolean>('rebaseWhenSync', false) === true;
			logger.debug(`syncAll(): config → ${config}`);

			const HEAD = repository.HEAD;

			if (!HEAD || !HEAD.upstream) {
				return;
			}

			await repository.sync(HEAD, rebase);
			logger.debug('<<< Exiting syncAll()');
		}));
	}

	@command('git.syncRebase', { repository: true })
	async syncRebase(repository: Repository): Promise<void> {
		try {
			await this._sync(repository, true);
		} catch (err) {
			logger.debug(`>>> Entering syncRebase(repository=${repository})`);
			if (/Cancelled/i.test(err && (err.message || err.stderr || ''))) {
				logger.error(`Exception in syncRebase(repository=${repository}): ${(err as Error).message}`, err);
				return;
			}

			logger.debug(`<<< Exiting syncRebase(repository=${repository})`);
			throw err;
		}
	}

	@command('git.publish', { repository: true })
	async publish(repository: Repository): Promise<void> {
		const branchName = repository.HEAD && repository.HEAD.name || '';
		logger.debug(`publish(repository=${repository}): branchName → ${branchName}`);
		const remotes = repository.remotes;

		if (remotes.length === 0) {
			logger.debug(`>>> Entering publish(repository=${repository})`);
			const publishers = this.model.getRemoteSourcePublishers();

			logger.debug(`publish(repository=${repository}): publishers → ${publishers}`);
			if (publishers.length === 0) {
				window.showWarningMessage(l10n.t('Your repository has no remotes configured to publish to.'));
				return;
			}

			let publisher: RemoteSourcePublisher;

			if (publishers.length === 1) {
				publisher = publishers[0];
			} else {
				const picks = publishers
					.map(provider => ({ label: (provider.icon ? `$(${provider.icon}) ` : '') + l10n.t('Publish to {0}', provider.name), alwaysShow: true, provider }));
				const placeHolder = l10n.t('Pick a provider to publish the branch "{0}" to:', branchName);
				const choice = await window.showQuickPick(picks, { placeHolder });

				if (!choice) {
					return;
				}

				publisher = choice.provider;
			}

			await publisher.publishRepository(new ApiRepository(repository));
			this.model.firePublishEvent(repository, branchName);

			logger.debug(`<<< Exiting publish(repository=${repository})`);
			return;
		}

		if (remotes.length === 1) {
			await repository.pushTo(remotes[0].name, branchName, true);
			logger.info(`publish(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
			this.model.firePublishEvent(repository, branchName);

			return;
		}

		const addRemote = new AddRemoteItem(this);
		const picks = [...repository.remotes.map(r => ({ label: r.name, description: r.pushUrl })), addRemote];
		logger.debug(`publish(repository=${repository}): picks → ${picks}`);
		const placeHolder = l10n.t('Pick a remote to publish the branch "{0}" to:', branchName);
		logger.debug(`publish(repository=${repository}): placeHolder → ${placeHolder}`);
		const choice = await window.showQuickPick(picks, { placeHolder });
		logger.debug(`publish(repository=${repository}): choice → ${choice}`);

		if (!choice) {
			return;
		}

		if (choice === addRemote) {
			const newRemote = await this.addRemote(repository);
			logger.debug(`publish(repository=${repository}): newRemote → ${newRemote}`);

			if (newRemote) {
				await repository.pushTo(newRemote, branchName, true);

				this.model.firePublishEvent(repository, branchName);
			}
		} else {
			await repository.pushTo(choice.label, branchName, true);

			this.model.firePublishEvent(repository, branchName);
		}
	}

	@command('git.ignore')
	async ignore(...resourceStates: SourceControlResourceState[]): Promise<void> {
		resourceStates = resourceStates.filter(s => !!s);

		if (resourceStates.length === 0 || (resourceStates[0] && !(resourceStates[0].resourceUri instanceof Uri))) {
			logger.debug(`>>> Entering ignore(resourceStates=${resourceStates})`);
			const resource = this.getSCMResource();

			logger.debug(`ignore(resourceStates=${resourceStates}): resource → ${resource}`);
			if (!resource) {
				return;
			}

			resourceStates = [resource];
		}

		logger.debug(`ignore(resourceStates=${resourceStates}): resourceStates → ${resourceStates}`);
		const resources = resourceStates
			.filter(s => s instanceof Resource)
			.map(r => r.resourceUri);

		if (!resources.length) {
			return;
		}

		await this.runByRepository(resources, async (repository, resources) => repository.ignore(resources));
		logger.info(`ignore(resourceStates)=${resourceStates}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.revealInExplorer')
	async revealInExplorer(resourceState: SourceControlResourceState): Promise<void> {
		if (!resourceState) {
			logger.debug(`>>> Entering revealInExplorer(resourceState=${resourceState})`);
			logger.debug(`<<< Exiting revealInExplorer(resourceState=${resourceState})`);
			return;
		}

		if (!(resourceState.resourceUri instanceof Uri)) {
			return;
		}

		await commands.executeCommand('revealInExplorer', resourceState.resourceUri);
	}

	@command('git.revealFileInOS.linux')
	@command('git.revealFileInOS.mac')
	@command('git.revealFileInOS.windows')
	async revealFileInOS(resourceState: SourceControlResourceState): Promise<void> {
		if (!resourceState) {
			logger.debug(`>>> Entering revealFileInOS(resourceState=${resourceState})`);
			logger.debug(`<<< Exiting revealFileInOS(resourceState=${resourceState})`);
			return;
		}

		if (!(resourceState.resourceUri instanceof Uri)) {
			return;
		}

		await commands.executeCommand('revealFileInOS', resourceState.resourceUri);
	}

	private async _stash(repository: Repository, includeUntracked = false, staged = false): Promise<boolean> {
		const noUnstagedChanges = repository.workingTreeGroup.resourceStates.length === 0
			&& (!includeUntracked || repository.untrackedGroup.resourceStates.length === 0);
		const noStagedChanges = repository.indexGroup.resourceStates.length === 0;

		if (staged) {
			logger.debug(`>>> Entering _stash(repository=${repository},includeUntracked=${includeUntracked},staged=${staged})`);
			if (noStagedChanges) {
				window.showInformationMessage(l10n.t('There are no staged changes to stash.'));
			logger.error(`Exception in _stash(repository=${repository},includeUntracked=${includeUntracked},staged=${staged}): ${(err as Error).message}`, err);
			logger.debug(`<<< Exiting _stash(repository=${repository},includeUntracked=${includeUntracked},staged=${staged})`);
				return false;
			}
		} else {
			if (noUnstagedChanges && noStagedChanges) {
				window.showInformationMessage(l10n.t('There are no changes to stash.'));
				return false;
			}
		}

		const config = workspace.getConfiguration('git', Uri.file(repository.root));
		logger.debug(`_stash(repository=${repository},includeUntracked=${includeUntracked},staged=${staged}): config → ${config}`);
		const promptToSaveFilesBeforeStashing = config.get<'always' | 'staged' | 'never'>('promptToSaveFilesBeforeStash');
		logger.debug(`_stash(repository=${repository},includeUntracked=${includeUntracked},staged=${staged}): promptToSaveFilesBeforeStashing → ${promptToSaveFilesBeforeStashing}`);

		if (promptToSaveFilesBeforeStashing !== 'never') {
			let documents = workspace.textDocuments
				.filter(d => !d.isUntitled && d.isDirty && isDescendant(repository.root, d.uri.fsPath));

			if (promptToSaveFilesBeforeStashing === 'staged' || repository.indexGroup.resourceStates.length > 0) {
				documents = documents
					.filter(d => repository.indexGroup.resourceStates.some(s => pathEquals(s.resourceUri.fsPath, d.uri.fsPath)));
			}

			if (documents.length > 0) {
				const message = documents.length === 1
					? l10n.t('The following file has unsaved changes which won\'t be included in the stash if you proceed: {0}.\n\nWould you like to save it before stashing?', path.basename(documents[0].uri.fsPath))
					: l10n.t('There are {0} unsaved files.\n\nWould you like to save them before stashing?', documents.length);
				const saveAndStash = l10n.t('Save All & Stash');
				logger.debug(`_stash(repository=${repository},includeUntracked=${includeUntracked},staged=${staged}): message → ${message}`);
				logger.debug(`_stash(repository=${repository},includeUntracked=${includeUntracked},staged=${staged}): saveAndStash → ${saveAndStash}`);
				const stash = l10n.t('Stash Anyway');
				const pick = await window.showWarningMessage(message, { modal: true }, saveAndStash, stash);
				logger.debug(`_stash(repository=${repository},includeUntracked=${includeUntracked},staged=${staged}): pick → ${pick}`);

				if (pick === saveAndStash) {
					await Promise.all(documents.map(d => d.save()));
				} else if (pick !== stash) {
					logger.debug(`>>> Entering stash(repository=${repository})`);
					logger.debug(`<<< Exiting stash(repository=${repository})`);
					return false; // do not stash on cancel
				}
			}
		}

		let message: string | undefined;

		if (config.get<boolean>('useCommitInputAsStashMessage') && (!repository.sourceControl.commitTemplate || repository.inputBox.value !== repository.sourceControl.commitTemplate)) {
			message = repository.inputBox.value;
		}

		message = await window.showInputBox({
			value: message,
			prompt: l10n.t('Optionally provide a stash message'),
			placeHolder: l10n.t('Stash message')
		});

		if (typeof message === 'undefined') {
			return false;
		}

		try {
			await repository.createStash(message, includeUntracked, staged);
			logger.info(`_stash(repository,includeUntracked,staged)=${repository},${includeUntracked},${staged}: database operation took ${Date.now() - startTime} ms`);
			return true;
		} catch (err) {
			if (/You do not have the initial commit yet/.test(err.stderr || '')) {
				window.showInformationMessage(l10n.t('The repository does not have any commits. Please make an initial commit before creating a stash.'));
				return false;
			}

			throw err;
		}
	}

	@command('git.stash', { repository: true })
	async stash(repository: Repository): Promise<boolean> {
		logger.debug(`>>> Entering stash(repository=${repository})`);
		const result = await this._stash(repository);
		return result;
	}

	@command('git.stashStaged', { repository: true })
	async stashStaged(repository: Repository): Promise<boolean> {
		logger.debug(`>>> Entering stashStaged(repository=${repository})`);
		const result = await this._stash(repository, false, true);
		logger.debug(`<<< Exiting stashStaged(repository=${repository})`);
		return result;
	}

	@command('git.stashIncludeUntracked', { repository: true })
	async stashIncludeUntracked(repository: Repository): Promise<boolean> {
		logger.debug(`>>> Entering stashIncludeUntracked(repository=${repository})`);
		const result = await this._stash(repository, true);
		logger.debug(`<<< Exiting stashIncludeUntracked(repository=${repository})`);
		return result;
	}

	@command('git.stashPop', { repository: true })
	async stashPop(repository: Repository): Promise<void> {
		const placeHolder = l10n.t('Pick a stash to pop');
		logger.debug(`stashPop(repository=${repository}): placeHolder → ${placeHolder}`);
		const stash = await this.pickStash(repository, placeHolder);

		if (!stash) {
			logger.debug(`>>> Entering stashPop(repository=${repository})`);
			return;
		}

		await repository.popStash(stash.index);
		logger.info(`stashPop(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.stashPopLatest', { repository: true })
	async stashPopLatest(repository: Repository): Promise<void> {
		const stashes = await repository.getStashes();
		logger.debug(`stashPopLatest(repository=${repository}): stashes → ${stashes}`);

		if (stashes.length === 0) {
			window.showInformationMessage(l10n.t('There are no stashes in the repository.'));
			logger.debug(`>>> Entering stashPopLatest(repository=${repository})`);
			logger.debug(`<<< Exiting stashPopLatest(repository=${repository})`);
			return;
		}

		await repository.popStash();
	}

	@command('git.stashPopEditor')
	async stashPopEditor(uri: Uri): Promise<void> {
		const result = await this.getStashFromUri(uri);
		if (!result) {
			logger.debug(`>>> Entering stashPopEditor(uri=${uri})`);
			return;
		}

		await commands.executeCommand('workbench.action.closeActiveEditor');
		await result.repository.popStash(result.stash.index);
		logger.info(`stashPopEditor(uri)=${uri}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.stashApply', { repository: true })
	async stashApply(repository: Repository): Promise<void> {
		const placeHolder = l10n.t('Pick a stash to apply');
		logger.debug(`stashApply(repository=${repository}): placeHolder → ${placeHolder}`);
		const stash = await this.pickStash(repository, placeHolder);

		if (!stash) {
			logger.debug(`>>> Entering stashApply(repository=${repository})`);
			return;
		}

		await repository.applyStash(stash.index);
		logger.info(`stashApply(repository)=${repository}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.stashApplyLatest', { repository: true })
	async stashApplyLatest(repository: Repository): Promise<void> {
		const stashes = await repository.getStashes();
		logger.debug(`stashApplyLatest(repository=${repository}): stashes → ${stashes}`);

		if (stashes.length === 0) {
			window.showInformationMessage(l10n.t('There are no stashes in the repository.'));
			logger.debug(`>>> Entering stashApplyLatest(repository=${repository})`);
			logger.debug(`<<< Exiting stashApplyLatest(repository=${repository})`);
			return;
		}

		await repository.applyStash();
	}

	@command('git.stashApplyEditor')
	async stashApplyEditor(uri: Uri): Promise<void> {
		const result = await this.getStashFromUri(uri);
		if (!result) {
			logger.debug(`>>> Entering stashApplyEditor(uri=${uri})`);
			return;
		}

		await commands.executeCommand('workbench.action.closeActiveEditor');
		await result.repository.applyStash(result.stash.index);
		logger.info(`stashApplyEditor(uri)=${uri}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.stashDrop', { repository: true })
	async stashDrop(repository: Repository): Promise<void> {
		const placeHolder = l10n.t('Pick a stash to drop');
		logger.debug(`stashDrop(repository=${repository}): placeHolder → ${placeHolder}`);
		const stash = await this.pickStash(repository, placeHolder);

		if (!stash) {
			logger.debug(`>>> Entering stashDrop(repository=${repository})`);
			logger.debug(`<<< Exiting stashDrop(repository=${repository})`);
			return;
		}

		await this._stashDrop(repository, stash.index, stash.description);
	}

	@command('git.stashDropAll', { repository: true })
	async stashDropAll(repository: Repository): Promise<void> {
		const stashes = await repository.getStashes();
		logger.debug(`stashDropAll(repository=${repository}): stashes → ${stashes}`);

		if (stashes.length === 0) {
			window.showInformationMessage(l10n.t('There are no stashes in the repository.'));
			logger.debug(`>>> Entering stashDropAll(repository=${repository})`);
			logger.debug(`<<< Exiting stashDropAll(repository=${repository})`);
			return;
		}

		// request confirmation for the operation
		const yes = l10n.t('Yes');
		logger.debug(`stashDropAll(repository=${repository}): yes → ${yes}`);
		const question = stashes.length === 1 ?
			l10n.t('Are you sure you want to drop ALL stashes? There is 1 stash that will be subject to pruning, and MAY BE IMPOSSIBLE TO RECOVER.') :
			l10n.t('Are you sure you want to drop ALL stashes? There are {0} stashes that will be subject to pruning, and MAY BE IMPOSSIBLE TO RECOVER.', stashes.length);

		const result = await window.showWarningMessage(question, { modal: true }, yes);
		if (result !== yes) {
			return;
		}

		await repository.dropStash();
	}

	@command('git.stashDropEditor')
	async stashDropEditor(uri: Uri): Promise<void> {
		const result = await this.getStashFromUri(uri);
		if (!result) {
			logger.debug(`>>> Entering stashDropEditor(uri=${uri})`);
			logger.debug(`<<< Exiting stashDropEditor(uri=${uri})`);
			return;
		}

		if (await this._stashDrop(result.repository, result.stash.index, result.stash.description)) {
			await commands.executeCommand('workbench.action.closeActiveEditor');
		}
	}

	async _stashDrop(repository: Repository, index: number, description: string): Promise<boolean> {
		const yes = l10n.t('Yes');
		const result = await window.showWarningMessage(
			l10n.t('Are you sure you want to drop the stash: {0}?', description),
			{ modal: true },
			yes
		);
		if (result !== yes) {
			logger.debug(`>>> Entering _stashDrop(repository=${repository},index=${index},description=${description})`);
			return false;
		}

		await repository.dropStash(index);
		return true;
	}

	@command('git.stashView', { repository: true })
	async stashView(repository: Repository): Promise<void> {
		const placeHolder = l10n.t('Pick a stash to view');
		logger.debug(`stashView(repository=${repository}): placeHolder → ${placeHolder}`);
		const stash = await this.pickStash(repository, placeHolder);

		if (!stash) {
			logger.debug(`>>> Entering stashView(repository=${repository})`);
			logger.debug(`<<< Exiting stashView(repository=${repository})`);
			return;
		}

		await this._viewStash(repository, stash);
	}

	private async pickStash(repository: Repository, placeHolder: string): Promise<Stash | undefined> {
		const getStashQuickPickItems = async (): Promise<StashItem[] | QuickPickItem[]> => {
			logger.debug(`>>> Entering pickStash(repository=${repository},placeHolder=${placeHolder})`);
			const stashes = await repository.getStashes();
			logger.debug('>>> Entering getStashQuickPickItems()');
			logger.debug('<<< Exiting getStashQuickPickItems()');
			return stashes.length > 0 ?
				stashes.map(stash => new StashItem(stash)) :
			logger.debug(`<<< Exiting pickStash(repository=${repository},placeHolder=${placeHolder})`);
				[{ label: l10n.t('$(info) This repository has no stashes.') }];
		};

		const result = await window.showQuickPick<StashItem | QuickPickItem>(getStashQuickPickItems(), { placeHolder });
		return result instanceof StashItem ? result.stash : undefined;
	}

	private async getStashFromUri(uri: Uri | undefined): Promise<{ repository: Repository; stash: Stash } | undefined> {
		if (!uri || uri.scheme !== 'git-stash') {
			logger.debug(`>>> Entering getStashFromUri(uri=${uri})`);
			logger.debug(`<<< Exiting getStashFromUri(uri=${uri})`);
			return undefined;
		}

		const stashUri = fromGitUri(uri);
		logger.debug(`getStashFromUri(uri=${uri}): stashUri → ${stashUri}`);

		// Repository
		const repository = this.model.getRepository(stashUri.path);
		logger.debug(`getStashFromUri(uri=${uri}): repository → ${repository}`);
		if (!repository) {
			return undefined;
		}

		// Stash
		const regex = /^stash@{(\d+)}$/;
		logger.debug(`getStashFromUri(uri=${uri}): regex → ${regex}`);
		const match = regex.exec(stashUri.ref);
		logger.debug(`getStashFromUri(uri=${uri}): match → ${match}`);
		if (!match) {
			return undefined;
		}

		const [, index] = match;
		const stashes = await repository.getStashes();
		logger.debug(`getStashFromUri(uri=${uri}): stashes → ${stashes}`);
		const stash = stashes.find(stash => stash.index === parseInt(index));
		if (!stash) {
			return undefined;
		}

		return { repository, stash };
	}

	private async _viewStash(repository: Repository, stash: Stash): Promise<void> {
		const stashChanges = await repository.showStash(stash.index);
		logger.debug(`_viewStash(repository=${repository},stash=${stash}): stashChanges → ${stashChanges}`);
		if (!stashChanges || stashChanges.length === 0) {
			logger.debug(`>>> Entering _viewStash(repository=${repository},stash=${stash})`);
			logger.debug(`<<< Exiting _viewStash(repository=${repository},stash=${stash})`);
			return;
		}

		// A stash commit can have up to 3 parents:
		// 1. The first parent is the commit that was HEAD when the stash was created.
		// 2. The second parent is the commit that represents the index when the stash was created.
		// 3. The third parent (when present) represents the untracked files when the stash was created.
		const stashFirstParentCommit = stash.parents.length > 0 ? stash.parents[0] : `${stash.hash}^`;
		const stashUntrackedFilesParentCommit = stash.parents.length === 3 ? stash.parents[2] : undefined;
		const stashUntrackedFiles: string[] = [];

		if (stashUntrackedFilesParentCommit) {
			const untrackedFiles = await repository.getObjectFiles(stashUntrackedFilesParentCommit);
			logger.debug(`_viewStash(repository=${repository},stash=${stash}): untrackedFiles → ${untrackedFiles}`);
			stashUntrackedFiles.push(...untrackedFiles.map(f => path.join(repository.root, f.file)));
		}

		const title = `Git Stash #${stash.index}: ${stash.description}`;
		const multiDiffSourceUri = toGitUri(Uri.file(repository.root), `stash@{${stash.index}}`, { scheme: 'git-stash' });
		logger.debug(`_viewStash(repository=${repository},stash=${stash}): multiDiffSourceUri → ${multiDiffSourceUri}`);

		const resources: { originalUri: Uri | undefined; modifiedUri: Uri | undefined }[] = [];
		for (const change of stashChanges) {
			const isChangeUntracked = !!stashUntrackedFiles.find(f => pathEquals(f, change.uri.fsPath));
			logger.debug(`_viewStash(repository=${repository},stash=${stash}): isChangeUntracked → ${isChangeUntracked}`);
			const modifiedUriRef = !isChangeUntracked ? stash.hash : stashUntrackedFilesParentCommit ?? stash.hash;

			resources.push(toMultiFileDiffEditorUris(change, stashFirstParentCommit, modifiedUriRef));
		}

		commands.executeCommand('_workbench.openMultiDiffEditor', { multiDiffSourceUri, title, resources });
	}

	@command('git.timeline.openDiff', { repository: false })
	async timelineOpenDiff(item: TimelineItem, uri: Uri | undefined, _source: string) {
		logger.debug(`>>> Entering timelineOpenDiff(item=${item},uri=${uri},_source=${_source})`);
		const cmd = this.resolveTimelineOpenDiffCommand(
			item, uri,
			{
				preserveFocus: true,
				preview: true,
				viewColumn: ViewColumn.Active
			},
		);
		if (cmd === undefined) {
		logger.debug(`<<< Exiting timelineOpenDiff(item=${item},uri=${uri},_source=${_source})`);
			return undefined;
		}

		return commands.executeCommand(cmd.command, ...(cmd.arguments ?? []));
	}

	resolveTimelineOpenDiffCommand(item: TimelineItem, uri: Uri | undefined, options?: TextDocumentShowOptions): Command | undefined {
		if (uri === undefined || uri === null || !GitTimelineItem.is(item)) {
			logger.debug(`>>> Entering resolveTimelineOpenDiffCommand(item=${item},uri=${uri},options=${options})`);
			logger.debug(`<<< Exiting resolveTimelineOpenDiffCommand(item=${item},uri=${uri},options=${options})`);
			return undefined;
		}

		const basename = path.basename(uri.fsPath);
		logger.debug(`resolveTimelineOpenDiffCommand(item=${item},uri=${uri},options=${options}): basename → ${basename}`);

		let title;
		if ((item.previousRef === 'HEAD' || item.previousRef === '~') && item.ref === '') {
			title = l10n.t('{0} (Working Tree)', basename);
		}
		else if (item.previousRef === 'HEAD' && item.ref === '~') {
			title = l10n.t('{0} (Index)', basename);
		} else {
			title = l10n.t('{0} ({1}) \u2194 {0} ({2})', basename, item.shortPreviousRef, item.shortRef);
		}

		return {
			command: 'vscode.diff',
			title: l10n.t('Open Comparison'),
			arguments: [toGitUri(uri, item.previousRef), item.ref === '' ? uri : toGitUri(uri, item.ref), title, options]
		};
	}

	@command('git.timeline.viewCommit', { repository: false })
	async timelineViewCommit(item: TimelineItem, uri: Uri | undefined, _source: string) {
		logger.debug(`>>> Entering timelineViewCommit(item=${item},uri=${uri},_source=${_source})`);
		if (!GitTimelineItem.is(item)) {
			return;
		}

		const cmd = await this._resolveTimelineOpenCommitCommand(
			item, uri,
			{
				preserveFocus: true,
				preview: true,
				viewColumn: ViewColumn.Active
			},
		);
		if (cmd === undefined) {
		logger.debug(`<<< Exiting timelineViewCommit(item=${item},uri=${uri},_source=${_source})`);
			return undefined;
		}

		return commands.executeCommand(cmd.command, ...(cmd.arguments ?? []));
	}

	private async _resolveTimelineOpenCommitCommand(item: TimelineItem, uri: Uri | undefined, options?: TextDocumentShowOptions): Promise<Command | undefined> {
		if (uri === undefined || uri === null || !GitTimelineItem.is(item)) {
			logger.debug(`>>> Entering _resolveTimelineOpenCommitCommand(item=${item},uri=${uri},options=${options})`);
			logger.debug(`<<< Exiting _resolveTimelineOpenCommitCommand(item=${item},uri=${uri},options=${options})`);
			return undefined;
		}

		const repository = await this.model.getRepository(uri.fsPath);
		logger.debug(`_resolveTimelineOpenCommitCommand(item=${item},uri=${uri},options=${options}): repository → ${repository}`);
		if (!repository) {
			return undefined;
		}

		const commit = await repository.getCommit(item.ref);
		logger.info(`_resolveTimelineOpenCommitCommand(item,uri,options)=${item},${uri},${options}: find operation took ${Date.now() - startTime} ms`);
		const commitParentId = commit.parents.length > 0 ? commit.parents[0] : await repository.getEmptyTree();
		const changes = await repository.diffBetweenWithStats(commitParentId, commit.hash);
		logger.debug(`_resolveTimelineOpenCommitCommand(item=${item},uri=${uri},options=${options}): commitParentId → ${commitParentId}`);
		logger.debug(`_resolveTimelineOpenCommitCommand(item=${item},uri=${uri},options=${options}): changes → ${changes}`);
		const resources = changes.map(c => toMultiFileDiffEditorUris(c, commitParentId, commit.hash));

		logger.debug(`_resolveTimelineOpenCommitCommand(item=${item},uri=${uri},options=${options}): resources → ${resources}`);
		const title = `${item.shortRef} - ${subject(commit.message)}`;
		logger.debug(`_resolveTimelineOpenCommitCommand(item=${item},uri=${uri},options=${options}): title → ${title}`);
		const multiDiffSourceUri = Uri.from({ scheme: 'scm-history-item', path: `${repository.root}/${commitParentId}..${commit.hash}` });
		logger.debug(`_resolveTimelineOpenCommitCommand(item=${item},uri=${uri},options=${options}): multiDiffSourceUri → ${multiDiffSourceUri}`);
		const reveal = { modifiedUri: toGitUri(uri, commit.hash) };

		return {
			command: '_workbench.openMultiDiffEditor',
			title: l10n.t('Open Commit'),
			arguments: [{ multiDiffSourceUri, title, resources, reveal }, options]
		};
	}

	@command('git.timeline.copyCommitId', { repository: false })
	async timelineCopyCommitId(item: TimelineItem, _uri: Uri | undefined, _source: string) {
		logger.debug(`>>> Entering timelineCopyCommitId(item=${item},_uri=${_uri},_source=${_source})`);
		if (!GitTimelineItem.is(item)) {
			return;
		}

		env.clipboard.writeText(item.ref);
		logger.debug(`<<< Exiting timelineCopyCommitId(item=${item},_uri=${_uri},_source=${_source})`);
	}

	@command('git.timeline.copyCommitMessage', { repository: false })
	async timelineCopyCommitMessage(item: TimelineItem, _uri: Uri | undefined, _source: string) {
		logger.debug(`>>> Entering timelineCopyCommitMessage(item=${item},_uri=${_uri},_source=${_source})`);
		if (!GitTimelineItem.is(item)) {
			return;
		}

		env.clipboard.writeText(item.message);
		logger.debug(`<<< Exiting timelineCopyCommitMessage(item=${item},_uri=${_uri},_source=${_source})`);
	}

	private _selectedForCompare: { uri: Uri; item: GitTimelineItem } | undefined;

	@command('git.timeline.selectForCompare', { repository: false })
	async timelineSelectForCompare(item: TimelineItem, uri: Uri | undefined, _source: string) {
		logger.debug(`>>> Entering timelineSelectForCompare(item=${item},uri=${uri},_source=${_source})`);
		if (!GitTimelineItem.is(item) || !uri) {
			return;
		}

		this._selectedForCompare = { uri, item };
		await commands.executeCommand('setContext', 'git.timeline.selectedForCompare', true);
	}

	@command('git.timeline.compareWithSelected', { repository: false })
	async timelineCompareWithSelected(item: TimelineItem, uri: Uri | undefined, _source: string) {
		logger.debug(`>>> Entering timelineCompareWithSelected(item=${item},uri=${uri},_source=${_source})`);
		if (!GitTimelineItem.is(item) || !uri || !this._selectedForCompare || uri.toString() !== this._selectedForCompare.uri.toString()) {
			return;
		}

		const { item: selected } = this._selectedForCompare;

		const basename = path.basename(uri.fsPath);
		logger.debug(`timelineCompareWithSelected(item=${item},uri=${uri},_source=${_source}): basename → ${basename}`);
		let leftTitle;
		if ((selected.previousRef === 'HEAD' || selected.previousRef === '~') && selected.ref === '') {
			leftTitle = l10n.t('{0} (Working Tree)', basename);
		}
		else if (selected.previousRef === 'HEAD' && selected.ref === '~') {
			leftTitle = l10n.t('{0} (Index)', basename);
		} else {
			leftTitle = l10n.t('{0} ({1})', basename, selected.shortRef);
		}

		let rightTitle;
		if ((item.previousRef === 'HEAD' || item.previousRef === '~') && item.ref === '') {
			rightTitle = l10n.t('{0} (Working Tree)', basename);
		}
		else if (item.previousRef === 'HEAD' && item.ref === '~') {
			rightTitle = l10n.t('{0} (Index)', basename);
		} else {
			rightTitle = l10n.t('{0} ({1})', basename, item.shortRef);
		}


		const title = l10n.t('{0} \u2194 {1}', leftTitle, rightTitle);
		await commands.executeCommand('vscode.diff', selected.ref === '' ? uri : toGitUri(uri, selected.ref), item.ref === '' ? uri : toGitUri(uri, item.ref), title);
		logger.debug(`<<< Exiting timelineCompareWithSelected(item=${item},uri=${uri},_source=${_source})`);
	}

	@command('git.rebaseAbort', { repository: true })
	async rebaseAbort(repository: Repository): Promise<void> {
		if (repository.rebaseCommit) {
			logger.debug(`>>> Entering rebaseAbort(repository=${repository})`);
			logger.debug(`<<< Exiting rebaseAbort(repository=${repository})`);
			await repository.rebaseAbort();
		} else {
			await window.showInformationMessage(l10n.t('No rebase in progress.'));
		}
	}

	@command('git.closeAllDiffEditors', { repository: true })
	closeDiffEditors(repository: Repository): void {
		logger.debug(`>>> Entering closeDiffEditors(repository=${repository})`);
		repository.closeDiffEditors(undefined, undefined, true);
	}

	@command('git.closeAllUnmodifiedEditors')
	closeUnmodifiedEditors(): void {
		const editorTabsToClose: Tab[] = [];

		// Collect all modified files
		const modifiedFiles: string[] = [];
		for (const repository of this.model.repositories) {
			logger.debug('>>> Entering closeUnmodifiedEditors()');
			modifiedFiles.push(...repository.indexGroup.resourceStates.map(r => r.resourceUri.fsPath));
			modifiedFiles.push(...repository.workingTreeGroup.resourceStates.map(r => r.resourceUri.fsPath));
			modifiedFiles.push(...repository.untrackedGroup.resourceStates.map(r => r.resourceUri.fsPath));
			logger.debug('<<< Exiting closeUnmodifiedEditors()');
			modifiedFiles.push(...repository.mergeGroup.resourceStates.map(r => r.resourceUri.fsPath));
		}

		// Collect all editor tabs that are not dirty and not modified
		for (const tab of window.tabGroups.all.map(g => g.tabs).flat()) {
			if (tab.isDirty) {
				continue;
			}

			if (tab.input instanceof TabInputText || tab.input instanceof TabInputNotebook) {
				const { uri } = tab.input;
				if (!modifiedFiles.find(p => pathEquals(p, uri.fsPath))) {
					editorTabsToClose.push(tab);
				}
			}
		}

		// Close editors
		window.tabGroups.close(editorTabsToClose, true);
	}

	@command('git.openRepositoriesInParentFolders')
	async openRepositoriesInParentFolders(): Promise<void> {
		const parentRepositories: string[] = [];

		const title = l10n.t('Open Repositories In Parent Folders');
		logger.debug(`openRepositoriesInParentFolders(): title → ${title}`);
		const placeHolder = l10n.t('Pick a repository to open');
		logger.debug(`openRepositoriesInParentFolders(): placeHolder → ${placeHolder}`);

		const allRepositoriesLabel = l10n.t('All Repositories');
		logger.debug(`openRepositoriesInParentFolders(): allRepositoriesLabel → ${allRepositoriesLabel}`);
		const allRepositoriesQuickPickItem: QuickPickItem = { label: allRepositoriesLabel };
		const repositoriesQuickPickItems: QuickPickItem[] = this.model.parentRepositories
			.sort(compareRepositoryLabel).map(r => new RepositoryItem(r));

		const items = this.model.parentRepositories.length === 1 ? [...repositoriesQuickPickItems] :
			[...repositoriesQuickPickItems, { label: '', kind: QuickPickItemKind.Separator }, allRepositoriesQuickPickItem];

		const repositoryItem = await window.showQuickPick(items, { title, placeHolder });
		logger.debug(`openRepositoriesInParentFolders(): repositoryItem → ${repositoryItem}`);
		logger.debug('>>> Entering openRepositoriesInParentFolders()');
		if (!repositoryItem) {
			return;
		}

		if (repositoryItem === allRepositoriesQuickPickItem) {
			// All Repositories
			parentRepositories.push(...this.model.parentRepositories);
		} else {
			// One Repository
			parentRepositories.push((repositoryItem as RepositoryItem).path);
		}

		for (const parentRepository of parentRepositories) {
			await this.model.openParentRepository(parentRepository);
		}
		logger.debug('<<< Exiting openRepositoriesInParentFolders()');
	}

	@command('git.manageUnsafeRepositories')
	async manageUnsafeRepositories(): Promise<void> {
		const unsafeRepositories: string[] = [];

		const quickpick = window.createQuickPick();
		logger.debug(`manageUnsafeRepositories(): quickpick → ${quickpick}`);
		quickpick.title = l10n.t('Manage Unsafe Repositories');
		quickpick.placeholder = l10n.t('Pick a repository to mark as safe and open');

		const allRepositoriesLabel = l10n.t('All Repositories');
		logger.debug(`manageUnsafeRepositories(): allRepositoriesLabel → ${allRepositoriesLabel}`);
		const allRepositoriesQuickPickItem: QuickPickItem = { label: allRepositoriesLabel };
		const repositoriesQuickPickItems: QuickPickItem[] = this.model.unsafeRepositories
			.sort(compareRepositoryLabel).map(r => new RepositoryItem(r));

		quickpick.items = this.model.unsafeRepositories.length === 1 ? [...repositoriesQuickPickItems] :
			[...repositoriesQuickPickItems, { label: '', kind: QuickPickItemKind.Separator }, allRepositoriesQuickPickItem];

		quickpick.show();
		logger.debug('>>> Entering manageUnsafeRepositories()');
		const repositoryItem = await new Promise<RepositoryItem | QuickPickItem | undefined>(
			resolve => {
				quickpick.onDidAccept(() => resolve(quickpick.activeItems[0]));
				quickpick.onDidHide(() => resolve(undefined));
			});
		quickpick.hide();
		logger.debug(`manageUnsafeRepositories(): repositoryItem → ${repositoryItem}`);

		if (!repositoryItem) {
			return;
		}

		if (repositoryItem.label === allRepositoriesLabel) {
			// All Repositories
			unsafeRepositories.push(...this.model.unsafeRepositories);
		} else {
			// One Repository
			unsafeRepositories.push((repositoryItem as RepositoryItem).path);
		}

		for (const unsafeRepository of unsafeRepositories) {
			// Mark as Safe
			await this.git.addSafeDirectory(this.model.getUnsafeRepositoryPath(unsafeRepository)!);

			// Open Repository
			await this.model.openRepository(unsafeRepository);
			this.model.deleteUnsafeRepository(unsafeRepository);
		}
		logger.debug('<<< Exiting manageUnsafeRepositories()');
	}

	@command('git.viewChanges', { repository: true })
	async viewChanges(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering viewChanges(repository=${repository})`);
		await this._viewResourceGroupChanges(repository, repository.workingTreeGroup);
		logger.debug(`<<< Exiting viewChanges(repository=${repository})`);
	}

	@command('git.viewStagedChanges', { repository: true })
	async viewStagedChanges(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering viewStagedChanges(repository=${repository})`);
		await this._viewResourceGroupChanges(repository, repository.indexGroup);
		logger.debug(`<<< Exiting viewStagedChanges(repository=${repository})`);
	}

	@command('git.viewUntrackedChanges', { repository: true })
	async viewUnstagedChanges(repository: Repository): Promise<void> {
		logger.debug(`>>> Entering viewUnstagedChanges(repository=${repository})`);
		await this._viewResourceGroupChanges(repository, repository.untrackedGroup);
		logger.debug(`<<< Exiting viewUnstagedChanges(repository=${repository})`);
	}

	private async _viewResourceGroupChanges(repository: Repository, resourceGroup: GitResourceGroup): Promise<void> {
		if (resourceGroup.resourceStates.length === 0) {
			logger.debug(`>>> Entering _viewResourceGroupChanges(repository=${repository},resourceGroup=${resourceGroup})`);
			switch (resourceGroup.id) {
				case 'index':
					window.showInformationMessage(l10n.t('The repository does not have any staged changes.'));
					break;
				case 'workingTree':
					window.showInformationMessage(l10n.t('The repository does not have any changes.'));
					break;
				case 'untracked':
					window.showInformationMessage(l10n.t('The repository does not have any untracked changes.'));
					break;
			}
			logger.debug(`<<< Exiting _viewResourceGroupChanges(repository=${repository},resourceGroup=${resourceGroup})`);
			return;
		}

		await commands.executeCommand('_workbench.openScmMultiDiffEditor', {
			title: `${repository.sourceControl.label}: ${resourceGroup.label}`,
			repositoryUri: Uri.file(repository.root),
			resourceGroupId: resourceGroup.id
		});
	}

	@command('git.copyCommitId', { repository: true })
	async copyCommitId(repository: Repository, historyItem: SourceControlHistoryItem): Promise<void> {
		if (!repository || !historyItem) {
			logger.debug(`>>> Entering copyCommitId(repository=${repository},historyItem=${historyItem})`);
			logger.debug(`<<< Exiting copyCommitId(repository=${repository},historyItem=${historyItem})`);
			return;
		}

		env.clipboard.writeText(historyItem.id);
	}

	@command('git.copyCommitMessage', { repository: true })
	async copyCommitMessage(repository: Repository, historyItem: SourceControlHistoryItem): Promise<void> {
		if (!repository || !historyItem) {
			logger.debug(`>>> Entering copyCommitMessage(repository=${repository},historyItem=${historyItem})`);
			logger.debug(`<<< Exiting copyCommitMessage(repository=${repository},historyItem=${historyItem})`);
			return;
		}

		env.clipboard.writeText(historyItem.message);
	}

	@command('git.viewCommit', { repository: true })
	async viewCommit(repository: Repository, historyItemId: string, revealUri?: Uri): Promise<void> {
		if (!repository || !historyItemId) {
			logger.debug(`>>> Entering viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri})`);
			logger.debug(`<<< Exiting viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri})`);
			return;
		}

		const rootUri = Uri.file(repository.root);
		logger.debug(`viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri}): rootUri → ${rootUri}`);
		const config = workspace.getConfiguration('git', rootUri);
		logger.debug(`viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri}): config → ${config}`);
		const commitShortHashLength = config.get<number>('commitShortHashLength', 7);

		const commit = await repository.getCommit(historyItemId);
		const title = `${truncate(historyItemId, commitShortHashLength, false)} - ${subject(commit.message)}`;
		const historyItemParentId = commit.parents.length > 0 ? commit.parents[0] : await repository.getEmptyTree();
		logger.debug(`viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri}): title → ${title}`);
		logger.debug(`viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri}): historyItemParentId → ${historyItemParentId}`);

		const multiDiffSourceUri = Uri.from({ scheme: 'scm-history-item', path: `${repository.root}/${historyItemParentId}..${historyItemId}` });
		logger.debug(`viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri}): multiDiffSourceUri → ${multiDiffSourceUri}`);

		const changes = await repository.diffBetweenWithStats(historyItemParentId, historyItemId);
		logger.debug(`viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri}): changes → ${changes}`);
		const resources = changes.map(c => toMultiFileDiffEditorUris(c, historyItemParentId, historyItemId));
		logger.debug(`viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri}): resources → ${resources}`);
		const reveal = revealUri ? { modifiedUri: toGitUri(revealUri, historyItemId) } : undefined;
		logger.debug(`viewCommit(repository=${repository},historyItemId=${historyItemId},revealUri=${revealUri}): reveal → ${reveal}`);

		await commands.executeCommand('_workbench.openMultiDiffEditor', { multiDiffSourceUri, title, resources, reveal });
	}

	@command('git.copyContentToClipboard')
	async copyContentToClipboard(content: string): Promise<void> {
		if (typeof content !== 'string') {
			logger.debug(`>>> Entering copyContentToClipboard(content=${content})`);
			logger.debug(`<<< Exiting copyContentToClipboard(content=${content})`);
			return;
		}

		env.clipboard.writeText(content);
	}

	@command('git.blame.toggleEditorDecoration')
	toggleBlameEditorDecoration(): void {
		logger.debug('>>> Entering toggleBlameEditorDecoration()');
		this._toggleBlameSetting('blame.editorDecoration.enabled');
		logger.debug('<<< Exiting toggleBlameEditorDecoration()');
	}

	@command('git.blame.toggleStatusBarItem')
	toggleBlameStatusBarItem(): void {
		logger.debug('>>> Entering toggleBlameStatusBarItem()');
		this._toggleBlameSetting('blame.statusBarItem.enabled');
		logger.debug('<<< Exiting toggleBlameStatusBarItem()');
	}

	private _toggleBlameSetting(setting: string): void {
		logger.debug(`>>> Entering _toggleBlameSetting(setting=${setting})`);
		const config = workspace.getConfiguration('git');
		logger.debug(`_toggleBlameSetting(setting=${setting}): config → ${config}`);
		const enabled = config.get<boolean>(setting) === true;
		logger.debug(`_toggleBlameSetting(setting=${setting}): enabled → ${enabled}`);

		config.update(setting, !enabled, true);
		logger.debug(`<<< Exiting _toggleBlameSetting(setting=${setting})`);
	}

	@command('git.repositories.createBranch', { repository: true })
	async artifactGroupCreateBranch(repository: Repository): Promise<void> {
		if (!repository) {
			logger.debug(`>>> Entering artifactGroupCreateBranch(repository=${repository})`);
			logger.debug(`<<< Exiting artifactGroupCreateBranch(repository=${repository})`);
			return;
		}

		await this._branch(repository, undefined, false);
	}

	@command('git.repositories.createTag', { repository: true })
	async artifactGroupCreateTag(repository: Repository): Promise<void> {
		if (!repository) {
			logger.debug(`>>> Entering artifactGroupCreateTag(repository=${repository})`);
			logger.debug(`<<< Exiting artifactGroupCreateTag(repository=${repository})`);
			return;
		}

		await this._createTag(repository);
	}

	@command('git.repositories.createWorktree', { repository: true })
	async artifactGroupCreateWorktree(repository: Repository): Promise<void> {
		if (!repository) {
			logger.debug(`>>> Entering artifactGroupCreateWorktree(repository=${repository})`);
			logger.debug(`<<< Exiting artifactGroupCreateWorktree(repository=${repository})`);
			return;
		}

		await this._createWorktree(repository);
	}

	@command('git.repositories.checkout', { repository: true })
	async artifactCheckout(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactCheckout(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactCheckout(repository=${repository},artifact=${artifact})`);
			return;
		}

		await this._checkout(repository, { treeish: artifact.name });
	}

	@command('git.repositories.checkoutDetached', { repository: true })
	async artifactCheckoutDetached(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactCheckoutDetached(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactCheckoutDetached(repository=${repository},artifact=${artifact})`);
			return;
		}

		await this._checkout(repository, { treeish: artifact.name, detached: true });
	}

	@command('git.repositories.merge', { repository: true })
	async artifactMerge(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactMerge(repository=${repository},artifact=${artifact})`);
			return;
		}

		await repository.merge(artifact.id);
		logger.info(`artifactMerge(repository,artifact)=${repository},${artifact}: update operation took ${Date.now() - startTime} ms`);
	}

	@command('git.repositories.rebase', { repository: true })
	async artifactRebase(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactRebase(repository=${repository},artifact=${artifact})`);
			return;
		}

		await repository.rebase(artifact.id);
		logger.info(`artifactRebase(repository,artifact)=${repository},${artifact}: database operation took ${Date.now() - startTime} ms`);
	}

	@command('git.repositories.createFrom', { repository: true })
	async artifactCreateFrom(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactCreateFrom(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactCreateFrom(repository=${repository},artifact=${artifact})`);
			return;
		}

		await this._branch(repository, undefined, false, artifact.id);
	}

	@command('git.repositories.compareRef', { repository: true })
	async artifactCompareWith(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactCompareWith(repository=${repository},artifact=${artifact})`);
			return;
		}

		const config = workspace.getConfiguration('git');
		logger.debug(`artifactCompareWith(repository=${repository},artifact=${artifact}): config → ${config}`);
		const showRefDetails = config.get<boolean>('showReferenceDetails') === true;
		logger.debug(`artifactCompareWith(repository=${repository},artifact=${artifact}): showRefDetails → ${showRefDetails}`);

		const getRefPicks = async () => {
			const refs = await repository.getRefs({ includeCommitDetails: showRefDetails });
			const processors = [
				new RefProcessor(RefType.Head, BranchItem),
				new RefProcessor(RefType.RemoteHead, BranchItem),
				new RefProcessor(RefType.Tag, BranchItem)
			];

			logger.info(`artifactCompareWith(repository,artifact)=${repository},${artifact}: find operation took ${Date.now() - startTime} ms`);
			const itemsProcessor = new RefItemsProcessor(repository, processors);
			return itemsProcessor.processRefs(refs);
		};

		const placeHolder = l10n.t('Select a reference to compare with');
		const sourceRef = await this.pickRef(getRefPicks(), placeHolder);

		if (!(sourceRef instanceof BranchItem) || !sourceRef.ref.commit) {
			logger.debug(`artifactCompareWith(repository=${repository},artifact=${artifact}): placeHolder → ${placeHolder}`);
			return;
		}

		await this._openChangesBetweenRefs(
			repository,
			{
				id: sourceRef.ref.commit,
				displayId: sourceRef.ref.name
			},
			{
				id: artifact.id,
				displayId: artifact.name
			});
			logger.debug(`artifactCompareWith(repository=${repository},artifact=${artifact}): sourceRef → ${sourceRef}`);
	}

	private async _createTag(repository: Repository, ref?: string): Promise<void> {
		const inputTagName = await window.showInputBox({
			placeHolder: l10n.t('Tag name'),
			prompt: l10n.t('Please provide a tag name'),
			ignoreFocusOut: true
		});

		if (!inputTagName) {
			logger.debug(`>>> Entering _createTag(repository=${repository},ref=${ref})`);
			return;
		}

		const inputMessage = await window.showInputBox({
			placeHolder: l10n.t('Message'),
			prompt: l10n.t('Please provide a message to annotate the tag'),
			ignoreFocusOut: true
		});

		const name = inputTagName.replace(/^\.|\/\.|\.\.|~|\^|:|\/$|\.lock$|\.lock\/|\\|\*|\s|^\s*$|\.$/g, '-');
		await repository.tag({ name, message: inputMessage, ref });
		logger.debug(`_createTag(repository=${repository},ref=${ref}): name → ${name}`);
	}

	@command('git.repositories.deleteBranch', { repository: true })
	async artifactDeleteBranch(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactDeleteBranch(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactDeleteBranch(repository=${repository},artifact=${artifact})`);
			return;
		}

		const message = l10n.t('Are you sure you want to delete branch "{0}"? This action will permanently remove the branch reference from the repository.', artifact.name);
		logger.debug(`artifactDeleteBranch(repository=${repository},artifact=${artifact}): message → ${message}`);
		const yes = l10n.t('Delete Branch');
		const result = await window.showWarningMessage(message, { modal: true }, yes);
		logger.debug(`artifactDeleteBranch(repository=${repository},artifact=${artifact}): yes → ${yes}`);
		if (result !== yes) {
			return;
		}

		await this._deleteBranch(repository, undefined, artifact.name, { remote: false });
	}

	@command('git.repositories.deleteTag', { repository: true })
	async artifactDeleteTag(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactDeleteTag(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactDeleteTag(repository=${repository},artifact=${artifact})`);
			return;
		}

		const message = l10n.t('Are you sure you want to delete tag "{0}"? This action will permanently remove the tag reference from the repository.', artifact.name);
		logger.debug(`artifactDeleteTag(repository=${repository},artifact=${artifact}): message → ${message}`);
		const yes = l10n.t('Delete Tag');
		const result = await window.showWarningMessage(message, { modal: true }, yes);
		logger.debug(`artifactDeleteTag(repository=${repository},artifact=${artifact}): yes → ${yes}`);
		if (result !== yes) {
			logger.debug(`>>> Entering result(args=${args})`);
			logger.error(`Exception in result(args=${args}): (no error binding)`);
			logger.debug(`<<< Exiting result(args=${args})`);
			return;
		}

		await repository.deleteTag(artifact.name);
	}

	@command('git.repositories.stashView', { repository: true })
	async artifactStashView(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactStashView(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactStashView(repository=${repository},artifact=${artifact})`);
			return;
		}

		// Extract stash index from artifact id
		const regex = /^stash@\{(\d+)\}$/;
		logger.debug(`artifactStashView(repository=${repository},artifact=${artifact}): regex → ${regex}`);
		const match = regex.exec(artifact.id);
		logger.debug(`artifactStashView(repository=${repository},artifact=${artifact}): match → ${match}`);
		if (!match) {
			return;
		}

		const stashes = await repository.getStashes();
		logger.debug(`artifactStashView(repository=${repository},artifact=${artifact}): stashes → ${stashes}`);
		const stash = stashes.find(s => s.index === parseInt(match[1]));
		if (!stash) {
			return;
		}

		await this._viewStash(repository, stash);
	}

	@command('git.repositories.stashApply', { repository: true })
	async artifactStashApply(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactStashApply(repository=${repository},artifact=${artifact})`);
			return;
		}

		// Extract stash index from artifact id (format: "stash@{index}")
		const regex = /^stash@\{(\d+)\}$/;
		logger.debug(`artifactStashApply(repository=${repository},artifact=${artifact}): regex → ${regex}`);
		const match = regex.exec(artifact.id);
		logger.debug(`artifactStashApply(repository=${repository},artifact=${artifact}): match → ${match}`);
		if (!match) {
			return;
		}

		const stashIndex = parseInt(match[1]);
		await repository.applyStash(stashIndex);
		logger.debug(`artifactStashApply(repository=${repository},artifact=${artifact}): stashIndex → ${stashIndex}`);
	}

	@command('git.repositories.stashPop', { repository: true })
	async artifactStashPop(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactStashPop(repository=${repository},artifact=${artifact})`);
			return;
		}

		// Extract stash index from artifact id (format: "stash@{index}")
		const regex = /^stash@\{(\d+)\}$/;
		logger.debug(`artifactStashPop(repository=${repository},artifact=${artifact}): regex → ${regex}`);
		const match = regex.exec(artifact.id);
		logger.debug(`artifactStashPop(repository=${repository},artifact=${artifact}): match → ${match}`);
		if (!match) {
			return;
		}

		const stashIndex = parseInt(match[1]);
		await repository.popStash(stashIndex);
		logger.debug(`artifactStashPop(repository=${repository},artifact=${artifact}): stashIndex → ${stashIndex}`);
	}

	@command('git.repositories.stashDrop', { repository: true })
	async artifactStashDrop(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactStashDrop(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactStashDrop(repository=${repository},artifact=${artifact})`);
			return;
		}

		// Extract stash index from artifact id
		const regex = /^stash@\{(\d+)\}$/;
		logger.debug(`artifactStashDrop(repository=${repository},artifact=${artifact}): regex → ${regex}`);
		const match = regex.exec(artifact.id);
		logger.debug(`artifactStashDrop(repository=${repository},artifact=${artifact}): match → ${match}`);
		if (!match) {
			return;
		}

		await this._stashDrop(repository, parseInt(match[1]), artifact.name);
	}

	@command('git.repositories.openWorktree', { repository: true })
	async artifactOpenWorktree(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactOpenWorktree(repository=${repository},artifact=${artifact})`);
			return;
		}

		const uri = Uri.file(artifact.id);
		await commands.executeCommand('vscode.openFolder', uri, { forceReuseWindow: true });
		logger.debug(`artifactOpenWorktree(repository=${repository},artifact=${artifact}): uri → ${uri}`);
	}

	@command('git.repositories.openWorktreeInNewWindow', { repository: true })
	async artifactOpenWorktreeInNewWindow(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactOpenWorktreeInNewWindow(repository=${repository},artifact=${artifact})`);
			return;
		}

		const uri = Uri.file(artifact.id);
		await commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: true });
		logger.debug(`artifactOpenWorktreeInNewWindow(repository=${repository},artifact=${artifact}): uri → ${uri}`);
	}

	@command('git.repositories.deleteWorktree', { repository: true })
	async artifactDeleteWorktree(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactDeleteWorktree(repository=${repository},artifact=${artifact})`);
			return;
		}

		await repository.deleteWorktree(artifact.id);
		logger.info(`artifactDeleteWorktree(repository,artifact)=${repository},${artifact}: delete operation took ${Date.now() - startTime} ms`);
	}

	@command('git.repositories.worktreeCopyBranchName', { repository: true })
	async artifactWorktreeCopyBranchName(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactWorktreeCopyBranchName(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactWorktreeCopyBranchName(repository=${repository},artifact=${artifact})`);
			return;
		}

		const worktrees = await repository.getWorktreeDetails();
		logger.debug(`artifactWorktreeCopyBranchName(repository=${repository},artifact=${artifact}): worktrees → ${worktrees}`);
		const worktree = worktrees.find(w => w.path === artifact.id);
		if (!worktree || worktree.detached) {
			logger.debug(`artifactWorktreeCopyBranchName(repository=${repository},artifact=${artifact}): worktree → ${worktree}`);
			return;
		}

		env.clipboard.writeText(worktree.ref.substring(11));
	}

	@command('git.repositories.worktreeCopyCommitHash', { repository: true })
	async artifactWorktreeCopyCommitHash(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactWorktreeCopyCommitHash(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactWorktreeCopyCommitHash(repository=${repository},artifact=${artifact})`);
			return;
		}

		const worktrees = await repository.getWorktreeDetails();
		logger.debug(`artifactWorktreeCopyCommitHash(repository=${repository},artifact=${artifact}): worktrees → ${worktrees}`);
		const worktree = worktrees.find(w => w.path === artifact.id);
		if (!worktree?.commitDetails) {
			logger.debug(`artifactWorktreeCopyCommitHash(repository=${repository},artifact=${artifact}): worktree → ${worktree}`);
			return;
		}

		env.clipboard.writeText(worktree.commitDetails.hash);
	}

	@command('git.repositories.worktreeCopyPath', { repository: true })
	async artifactWorktreeCopyPath(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactWorktreeCopyPath(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactWorktreeCopyPath(repository=${repository},artifact=${artifact})`);
			return;
		}

		env.clipboard.writeText(artifact.id);
	}

	@command('git.repositories.copyCommitHash', { repository: true })
	async artifactCopyCommitHash(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactCopyCommitHash(repository=${repository},artifact=${artifact})`);
			return;
		}

		const commit = await repository.getCommit(artifact.id);
		env.clipboard.writeText(commit.hash);
		logger.info(`artifactCopyCommitHash(repository,artifact)=${repository},${artifact}: find operation took ${Date.now() - startTime} ms`);
	}

	@command('git.repositories.copyBranchName', { repository: true })
	async artifactCopyBranchName(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactCopyBranchName(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactCopyBranchName(repository=${repository},artifact=${artifact})`);
			return;
		}

		env.clipboard.writeText(artifact.name);
	}

	@command('git.repositories.copyTagName', { repository: true })
	async artifactCopyTagName(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactCopyTagName(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactCopyTagName(repository=${repository},artifact=${artifact})`);
			return;
		}

		env.clipboard.writeText(artifact.name);
	}

	@command('git.repositories.copyStashName', { repository: true })
	async artifactCopyStashName(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact) {
			logger.debug(`>>> Entering artifactCopyStashName(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactCopyStashName(repository=${repository},artifact=${artifact})`);
			return;
		}

		env.clipboard.writeText(artifact.name);
	}

	@command('git.repositories.stashCopyBranchName', { repository: true })
	async artifactStashCopyBranchName(repository: Repository, artifact: SourceControlArtifact): Promise<void> {
		if (!repository || !artifact?.description) {
			logger.debug(`>>> Entering artifactStashCopyBranchName(repository=${repository},artifact=${artifact})`);
			logger.debug(`<<< Exiting artifactStashCopyBranchName(repository=${repository},artifact=${artifact})`);
			return;
		}

		const stashes = await repository.getStashes();
		logger.debug(`artifactStashCopyBranchName(repository=${repository},artifact=${artifact}): stashes → ${stashes}`);
		const stash = stashes.find(s => artifact.id === `stash@{${s.index}}`);
		if (!stash?.branchName) {
			return;
		}

		env.clipboard.writeText(stash.branchName);
	}

	private createCommand(id: string, key: string, method: Function, options: ScmCommandOptions): (...args: any[]) => any {
		const result = (...args: any[]) => {
			let result: Promise<any>;

			if (!options.repository) {
				result = Promise.resolve(method.apply(this, args));
			} else {
				// try to guess the repository based on the first argument
				const repository = this.model.getRepository(args[0]);
				logger.debug(`result(args=${args}): repository → ${repository}`);
				let repositoryPromise: Promise<Repository | undefined>;

				if (repository) {
					repositoryPromise = Promise.resolve(repository);
				} else {
					repositoryPromise = this.model.pickRepository(options.repositoryFilter);
				}

				result = repositoryPromise.then(repository => {
					if (!repository) {
						return Promise.resolve();
					}

					return Promise.resolve(method.apply(this, [repository, ...args.slice(1)]));
				});
			}

			/* __GDPR__
				"git.command" : {
					"owner": "lszomoru",
					"command" : { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "The command id of the command being executed" }
				}
			*/
			this.telemetryReporter.sendTelemetryEvent('git.command', { command: id });

			return result.catch(err => {
				const options: MessageOptions = {
					modal: true
				};

				let message: string;
				let type: 'error' | 'warning' | 'information' = 'error';

				const choices = new Map<string, () => void>();
				const openOutputChannelChoice = l10n.t('Open Git Log');
				const outputChannelLogger = this.logger;
				choices.set(openOutputChannelChoice, () => outputChannelLogger.show());

				const showCommandOutputChoice = l10n.t('Show Command Output');
				if (err.stderr) {
					logger.error(`Exception in createCommand(id=${id},key=${key},method=${method},options=${options}): (no error binding)`);
					choices.set(showCommandOutputChoice, async () => {
						const timestamp = new Date().getTime();
						const uri = Uri.parse(`git-output:/git-error-${timestamp}`);

						let command = 'git';

						if (err.gitArgs) {
							command = `${command} ${err.gitArgs.join(' ')}`;
						} else if (err.gitCommand) {
							command = `${command} ${err.gitCommand}`;
						}

						this.commandErrors.set(uri, `> ${command}\n${err.stderr}`);

						try {
							const doc = await workspace.openTextDocument(uri);
							await window.showTextDocument(doc);
						} finally {
							this.commandErrors.delete(uri);
						}
					});
				}

				switch (err.gitErrorCode) {
					case GitErrorCodes.DirtyWorkTree:
						message = l10n.t('Please clean your repository working tree before checkout.');
						break;
					case GitErrorCodes.PushRejected:
						message = l10n.t('Can\'t push refs to remote. Try running "Pull" first to integrate your changes.');
						break;
					case GitErrorCodes.ForcePushWithLeaseRejected:
					case GitErrorCodes.ForcePushWithLeaseIfIncludesRejected:
						message = l10n.t('Can\'t force push refs to remote. The tip of the remote-tracking branch has been updated since the last checkout. Try running "Pull" first to pull the latest changes from the remote branch first.');
						break;
					case GitErrorCodes.Conflict:
						message = l10n.t('There are merge conflicts. Please resolve them before committing your changes.');
						type = 'warning';
						choices.clear();
						choices.set(l10n.t('Show Changes'), () => commands.executeCommand('workbench.view.scm'));
						options.modal = false;
						logger.debug(`createCommand(id=${id},key=${key},method=${method},options=${options}): options.modal → ${options.modal}`);
						break;
					case GitErrorCodes.StashConflict:
						logger.debug(`result(args=${args}): options.modal → ${options.modal}`);
						message = l10n.t('There are merge conflicts while applying the stash. Please resolve them before committing your changes.');
						type = 'warning';
						choices.clear();
						choices.set(l10n.t('Show Changes'), () => commands.executeCommand('workbench.view.scm'));
						options.modal = false;
						break;
					case GitErrorCodes.AuthenticationFailed: {
						const regex = /Authentication failed for '(.*)'/i;
						const match = regex.exec(err.stderr || String(err));

						message = match
							? l10n.t('Failed to authenticate to git remote:\n\n{0}', match[1])
							: l10n.t('Failed to authenticate to git remote.');
						break;
					}
					case GitErrorCodes.NoUserNameConfigured:
					case GitErrorCodes.NoUserEmailConfigured:
						message = l10n.t('Make sure you configure your "user.name" and "user.email" in git.');
						choices.set(l10n.t('Learn More'), () => commands.executeCommand('vscode.open', Uri.parse('https://aka.ms/vscode-setup-git')));
						break;
					case GitErrorCodes.EmptyCommitMessage:
						message = l10n.t('Commit operation was cancelled due to empty commit message.');
						choices.clear();
						type = 'information';
						options.modal = false;
						break;
					case GitErrorCodes.CherryPickEmpty:
						message = l10n.t('The changes are already present in the current branch.');
						choices.clear();
						type = 'information';
						options.modal = false;
						break;
					case GitErrorCodes.CherryPickConflict:
						message = l10n.t('There were merge conflicts while cherry picking the changes. Resolve the conflicts before committing them.');
						type = 'warning';
						choices.set(l10n.t('Show Changes'), () => commands.executeCommand('workbench.view.scm'));
						options.modal = false;
						break;
					default: {
						const hintLines = (err.stderr || err.stdout || err.message || String(err))
							.replace(/^error: /mi, '')
							.replace(/^> husky.*$/mi, '')
							.split(/[\r\n]/)
							.filter((line: string) => !!line);

						message = hintLines.length > 0
							? l10n.t('Git: {0}', err.stdout ? hintLines[hintLines.length - 1] : hintLines[0])
							: l10n.t('Git error');

						break;
					}
				}

				if (!message) {
					console.error(err);
					return;
				}

				// We explicitly do not await this promise, because we do not
				// want the command execution to be stuck waiting for the user
				// to take action on the notification.
				this.showErrorNotification(type, message, options, choices);
			});
		};

		// patch this object, so people can call methods directly
		(this as Record<string, unknown>)[key] = result;

		return result;
	}

	private async showErrorNotification(type: 'error' | 'warning' | 'information', message: string, options: MessageOptions, choices: Map<string, () => void>): Promise<void> {
		let result: string | undefined;
		const allChoices = Array.from(choices.keys());

		switch (type) {
			case 'error':
				result = await window.showErrorMessage(message, options, ...allChoices);
				logger.debug(`showErrorNotification(type=${type},message=${message},options=${options},choices=${choices}): allChoices → ${allChoices}`);
				break;
			case 'warning':
				result = await window.showWarningMessage(message, options, ...allChoices);
				break;
			case 'information':
				result = await window.showInformationMessage(message, options, ...allChoices);
				break;
		}

		if (result) {
			const resultFn = choices.get(result);
			logger.debug(`showErrorNotification(type=${type},message=${message},options=${options},choices=${choices}): resultFn → ${resultFn}`);

			resultFn?.();
		}
	}

	private getSCMResource(uri?: Uri): Resource | undefined {
		uri = uri ?? window.activeNotebookEditor?.notebook.uri ?? window.activeTextEditor?.document.uri;

		// A notebook diff editor is neither the active text nor notebook editor, so
		// fall back to its modified resource.
		if (!uri && window.tabGroups.activeTabGroup.activeTab?.input instanceof TabInputNotebookDiff) {
			logger.debug(`>>> Entering getSCMResource(uri=${uri})`);
			logger.debug(`<<< Exiting getSCMResource(uri=${uri})`);
			uri = window.tabGroups.activeTabGroup.activeTab.input.modified;
		}

		this.logger.debug(`[CommandCenter][getSCMResource] git.getSCMResource.uri: ${uri && uri.toString()}`);

		for (const r of this.model.repositories.map(r => r.root)) {
			this.logger.debug(`[CommandCenter][getSCMResource] repo root: ${r}`);
		}

		if (!uri) {
			return undefined;
		}

		if (isGitUri(uri)) {
			const { path } = fromGitUri(uri);
			uri = Uri.file(path);
		}

		if (uri.scheme === 'file') {
			const uriString = uri.toString();
			const repository = this.model.getRepository(uri);

			if (!repository) {
				return undefined;
			}

			return repository.workingTreeGroup.resourceStates.filter(r => r.resourceUri.toString() === uriString)[0]
				|| repository.indexGroup.resourceStates.filter(r => r.resourceUri.toString() === uriString)[0]
				|| repository.mergeGroup.resourceStates.filter(r => r.resourceUri.toString() === uriString)[0];
		}
		return undefined;
	}

	private runByRepository<T>(resource: Uri, fn: (repository: Repository, resource: Uri) => Promise<T>): Promise<T[]>;
	private runByRepository<T>(resources: Uri[], fn: (repository: Repository, resources: Uri[]) => Promise<T>): Promise<T[]>;
	private async runByRepository<T>(arg: Uri | Uri[], fn: (repository: Repository, resources: any) => Promise<T>): Promise<T[]> {
		const resources = arg instanceof Uri ? [arg] : arg;
		const isSingleResource = arg instanceof Uri;

		const groups = resources.reduce((result, resource) => {
			let repository = this.model.getRepository(resource);
			logger.debug(`runByRepository(arg=${arg},fn=${fn}): repository → ${repository}`);

			if (!repository) {
				console.warn('Could not find git repository for ', resource);
				return result;
			}

			// Could it be a submodule?
			if (pathEquals(resource.fsPath, repository.root)) {
				repository = this.model.getRepositoryForSubmodule(resource) || repository;
			}

			const tuple = result.filter(p => p.repository === repository)[0];
			logger.debug(`runByRepository(arg=${arg},fn=${fn}): tuple → ${tuple}`);

			if (tuple) {
				tuple.resources.push(resource);
			} else {
				result.push({ repository, resources: [resource] });
			}

		logger.debug(`runByRepository(arg=${arg},fn=${fn}): groups → ${groups}`);
			return result;
		}, [] as { repository: Repository; resources: Uri[] }[]);

		const promises = groups
			.map(({ repository, resources }) => fn(repository as Repository, isSingleResource ? resources[0] : resources));

		return Promise.all(promises);
	}

	dispose(): void {
		logger.debug('>>> Entering dispose()');
		this.disposables.forEach(d => d.dispose());
		logger.debug('<<< Exiting dispose()');
	}
}
