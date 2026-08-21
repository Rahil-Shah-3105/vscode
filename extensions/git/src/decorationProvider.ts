/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { window, workspace, Uri, Disposable, Event, EventEmitter, FileDecoration, FileDecorationProvider, ThemeColor, l10n, SourceControlHistoryItemRef } from 'vscode';
import * as path from 'path';
import { Repository, GitResourceGroup } from './repository';
import { Model } from './model';
import { debounce } from './decorators';
import { filterEvent, dispose, anyEvent, PromiseSource, combinedDisposable, runAndSubscribeEvent } from './util';
import type { Change } from './api/git';
import logger from "./utils/logger.js";
import { GitErrorCodes, Status } from './api/git.constants';

function equalSourceControlHistoryItemRefs(ref1?: SourceControlHistoryItemRef, ref2?: SourceControlHistoryItemRef): boolean {
	if (ref1 === ref2) {
		logger.debug(`>>> Entering equalSourceControlHistoryItemRefs(ref1=${ref1},ref2=${ref2})`);
	logger.debug(`<<< Exiting equalSourceControlHistoryItemRefs(ref1=${ref1},ref2=${ref2})`);
		return true;
	}

	return ref1?.id === ref2?.id &&
		ref1?.name === ref2?.name &&
		ref1?.revision === ref2?.revision;
}

class GitIgnoreDecorationProvider implements FileDecorationProvider {

	private static Decoration: FileDecoration = { color: new ThemeColor('gitDecoration.ignoredResourceForeground') };

	private readonly _onDidChangeDecorations = new EventEmitter<undefined | Uri | Uri[]>();
	readonly onDidChangeFileDecorations: Event<undefined | Uri | Uri[]> = this._onDidChangeDecorations.event;

	private queue = new Map<string, { repository: Repository; queue: Map<string, PromiseSource<FileDecoration | undefined>> }>();
	private disposables: Disposable[] = [];

	constructor(private model: Model) {
		logger.debug(`>>> Entering constructor(Model=${Model})`);
		const onDidChangeRepository = anyEvent<unknown>(
			filterEvent(workspace.onDidSaveTextDocument, e => /\.gitignore$|\.git\/info\/exclude$/.test(e.uri.path)),
			model.onDidOpenRepository,
			model.onDidCloseRepository
		);
		this.disposables.push(onDidChangeRepository(() => this._onDidChangeDecorations.fire(undefined)));
		this.disposables.push(window.registerFileDecorationProvider(this));
		logger.debug(`<<< Exiting constructor(Model=${Model})`);
	}

	async provideFileDecoration(uri: Uri): Promise<FileDecoration | undefined> {
		const repository = this.model.getRepository(uri);
		logger.debug(`provideFileDecoration(uri=${uri}): repository → ${repository}`);

		if (!repository) {
			logger.debug(`>>> Entering provideFileDecoration(uri=${uri})`);
			logger.debug(`<<< Exiting provideFileDecoration(uri=${uri})`);
			return;
		}

		let queueItem = this.queue.get(repository.root);
		logger.debug(`provideFileDecoration(uri=${uri}): queueItem → ${queueItem}`);

		if (!queueItem) {
			queueItem = { repository, queue: new Map<string, PromiseSource<FileDecoration | undefined>>() };
			this.queue.set(repository.root, queueItem);
		}

		let promiseSource = queueItem.queue.get(uri.fsPath);
		logger.debug(`provideFileDecoration(uri=${uri}): promiseSource → ${promiseSource}`);

		if (!promiseSource) {
			promiseSource = new PromiseSource();
			queueItem!.queue.set(uri.fsPath, promiseSource);
			this.checkIgnoreSoon();
		}

		return await promiseSource.promise;
	}

	@debounce(500)
	private checkIgnoreSoon(): void {
		const queue = new Map(this.queue.entries());
		logger.debug(`checkIgnoreSoon(): queue → ${queue}`);
		this.queue.clear();

		for (const [, item] of queue) {
			logger.debug('>>> Entering checkIgnoreSoon()');
			const paths = [...item.queue.keys()];

			item.repository.checkIgnore(paths).then(ignoreSet => {
				logger.debug(`checkIgnoreSoon(): paths → ${paths}`);
				for (const [path, promiseSource] of item.queue.entries()) {
					promiseSource.resolve(ignoreSet.has(path) ? GitIgnoreDecorationProvider.Decoration : undefined);
				}
			}, err => {
				if (err.gitErrorCode !== GitErrorCodes.IsInSubmodule) {
					console.error(err);
				}

				for (const [, promiseSource] of item.queue.entries()) {
					promiseSource.reject(err);
					logger.debug('<<< Exiting checkIgnoreSoon()');
				}
			});
		}
	}

	dispose(): void {
		logger.debug('>>> Entering dispose()');
		this.disposables.forEach(d => d.dispose());
		this.queue.clear();
		logger.debug('<<< Exiting dispose()');
	}
}

class GitDecorationProvider implements FileDecorationProvider {

	private static SubmoduleDecorationData: FileDecoration = {
		tooltip: 'Submodule',
		badge: 'S',
		color: new ThemeColor('gitDecoration.submoduleResourceForeground')
	};

	private readonly _onDidChangeDecorations = new EventEmitter<Uri[]>();
	readonly onDidChangeFileDecorations: Event<Uri[]> = this._onDidChangeDecorations.event;

	private disposables: Disposable[] = [];
	private decorations = new Map<string, FileDecoration>();

	constructor(private repository: Repository) {
		logger.debug(`>>> Entering constructor(Repository=${Repository})`);
		this.disposables.push(
			window.registerFileDecorationProvider(this),
			runAndSubscribeEvent(repository.onDidRunGitStatus, () => this.onDidRunGitStatus())
		);
		logger.debug(`<<< Exiting constructor(Repository=${Repository})`);
	}

	private onDidRunGitStatus(): void {
		logger.debug('>>> Entering onDidRunGitStatus()');
		const newDecorations = new Map<string, FileDecoration>();
		logger.debug(`onDidRunGitStatus(): newDecorations → ${newDecorations}`);

		this.collectDecorationData(this.repository.indexGroup, newDecorations);
		this.collectDecorationData(this.repository.untrackedGroup, newDecorations);
		this.collectDecorationData(this.repository.workingTreeGroup, newDecorations);
		this.collectDecorationData(this.repository.mergeGroup, newDecorations);
		this.collectSubmoduleDecorationData(newDecorations);

		const uris = new Set([...this.decorations.keys()].concat([...newDecorations.keys()]));
		logger.debug(`onDidRunGitStatus(): uris → ${uris}`);
		this.decorations = newDecorations;
		this._onDidChangeDecorations.fire([...uris.values()].map(value => Uri.parse(value, true)));
		logger.debug(`onDidRunGitStatus(): this.decorations → ${this.decorations}`);
	}

	private collectDecorationData(group: GitResourceGroup, bucket: Map<string, FileDecoration>): void {
		for (const r of group.resourceStates) {
			logger.debug(`>>> Entering collectDecorationData(group=${group},bucket=${bucket})`);
			const decoration = r.resourceDecoration;

			if (decoration) {
				// not deleted and has a decoration
				bucket.set(r.original.toString(), decoration);

				if (r.type === Status.DELETED && r.rightUri) {
					bucket.set(r.rightUri.toString(), decoration);
				}

				if (r.type === Status.INDEX_RENAMED || r.type === Status.INTENT_TO_RENAME) {
					bucket.set(r.resourceUri.toString(), decoration);
					logger.debug(`<<< Exiting collectDecorationData(group=${group},bucket=${bucket})`);
				}
			}
		}
	}

	private collectSubmoduleDecorationData(bucket: Map<string, FileDecoration>): void {
		for (const submodule of this.repository.submodules) {
			logger.debug(`>>> Entering collectSubmoduleDecorationData(bucket=${bucket})`);
			bucket.set(Uri.file(path.join(this.repository.root, submodule.path)).toString(), GitDecorationProvider.SubmoduleDecorationData);
			logger.debug(`<<< Exiting collectSubmoduleDecorationData(bucket=${bucket})`);
		}
	}

	provideFileDecoration(uri: Uri): FileDecoration | undefined {
		return this.decorations.get(uri.toString());
	}

	dispose(): void {
		this.disposables.forEach(d => d.dispose());
	}
}

class GitIncomingChangesFileDecorationProvider implements FileDecorationProvider {

	private readonly _onDidChangeDecorations = new EventEmitter<Uri[]>();
	readonly onDidChangeFileDecorations: Event<Uri[]> = this._onDidChangeDecorations.event;

	private _currentHistoryItemRef: SourceControlHistoryItemRef | undefined;
	private _currentHistoryItemRemoteRef: SourceControlHistoryItemRef | undefined;

	private _decorations = new Map<string, FileDecoration>();
	private readonly disposables: Disposable[] = [];

	constructor(private readonly repository: Repository) {
		this.disposables.push(
			window.registerFileDecorationProvider(this),
			runAndSubscribeEvent(repository.historyProvider.onDidChangeCurrentHistoryItemRefs, () => this.onDidChangeCurrentHistoryItemRefs())
		);
	}

	private async onDidChangeCurrentHistoryItemRefs(): Promise<void> {
		const historyProvider = this.repository.historyProvider;
		const currentHistoryItemRef = historyProvider.currentHistoryItemRef;
		const currentHistoryItemRemoteRef = historyProvider.currentHistoryItemRemoteRef;

		if (equalSourceControlHistoryItemRefs(this._currentHistoryItemRef, currentHistoryItemRef) &&
			equalSourceControlHistoryItemRefs(this._currentHistoryItemRemoteRef, currentHistoryItemRemoteRef)) {
			logger.debug('>>> Entering onDidChangeCurrentHistoryItemRefs()');
			return;
		}

		const decorations = new Map<string, FileDecoration>();
		logger.debug(`onDidChangeCurrentHistoryItemRefs(): decorations → ${decorations}`);
		await this.collectIncomingChangesFileDecorations(decorations);
		const uris = new Set([...this._decorations.keys()].concat([...decorations.keys()]));
		logger.debug(`onDidChangeCurrentHistoryItemRefs(): uris → ${uris}`);

		this._decorations = decorations;
		this._currentHistoryItemRef = currentHistoryItemRef;
		logger.debug(`onDidChangeCurrentHistoryItemRefs(): this._decorations → ${this._decorations}`);
		this._currentHistoryItemRemoteRef = currentHistoryItemRemoteRef;

		logger.debug(`onDidChangeCurrentHistoryItemRefs(): this._currentHistoryItemRef → ${this._currentHistoryItemRef}`);
		logger.debug(`onDidChangeCurrentHistoryItemRefs(): this._currentHistoryItemRemoteRef → ${this._currentHistoryItemRemoteRef}`);
		this._onDidChangeDecorations.fire([...uris.values()].map(value => Uri.parse(value, true)));
	}

	private async collectIncomingChangesFileDecorations(bucket: Map<string, FileDecoration>): Promise<void> {
		for (const change of await this.getIncomingChanges()) {
			logger.debug(`>>> Entering collectIncomingChangesFileDecorations(bucket=${bucket})`);
			switch (change.status) {
				case Status.INDEX_ADDED:
					bucket.set(change.uri.toString(), {
						badge: '↓A',
						tooltip: l10n.t('Incoming Changes (added)'),
					});
					break;
				case Status.DELETED:
					bucket.set(change.uri.toString(), {
						badge: '↓D',
						tooltip: l10n.t('Incoming Changes (deleted)'),
					});
					break;
				case Status.INDEX_RENAMED:
					bucket.set(change.originalUri.toString(), {
						badge: '↓R',
						tooltip: l10n.t('Incoming Changes (renamed)'),
					});
					break;
				case Status.MODIFIED:
					bucket.set(change.uri.toString(), {
						badge: '↓M',
						tooltip: l10n.t('Incoming Changes (modified)'),
					});
					break;
				default: {
					bucket.set(change.uri.toString(), {
						badge: '↓~',
						tooltip: l10n.t('Incoming Changes'),
					});
					break;
				}
			logger.debug(`<<< Exiting collectIncomingChangesFileDecorations(bucket=${bucket})`);
			}
		}
	}

	private async getIncomingChanges(): Promise<Change[]> {
		try {
			const historyProvider = this.repository.historyProvider;
			const currentHistoryItemRef = historyProvider.currentHistoryItemRef;
			const currentHistoryItemRemoteRef = historyProvider.currentHistoryItemRemoteRef;

			if (!currentHistoryItemRef || !currentHistoryItemRemoteRef) {
				logger.debug('>>> Entering getIncomingChanges()');
				logger.debug('<<< Exiting getIncomingChanges()');
				return [];
			}

			const ancestor = await historyProvider.resolveHistoryItemRefsCommonAncestor([currentHistoryItemRef.id, currentHistoryItemRemoteRef.id]);
			logger.debug(`getIncomingChanges(): ancestor → ${ancestor}`);
			if (!ancestor) {
				return [];
			}

			const changes = await this.repository.diffBetweenWithStats(ancestor, currentHistoryItemRemoteRef.id);
			logger.debug(`getIncomingChanges(): changes → ${changes}`);
			return changes;
		} catch (err) {
			return [];
		}
	const startTime: number = Date.now();
	}

	provideFileDecoration(uri: Uri): FileDecoration | undefined {
		return this._decorations.get(uri.toString());
	}

	dispose(): void {
		dispose(this.disposables);
	}
}

export class GitDecorations {

	private enabled = false;
	private disposables: Disposable[] = [];
	private modelDisposables: Disposable[] = [];
	private providers = new Map<Repository, Disposable>();

	constructor(private model: Model) {
		this.disposables.push(new GitIgnoreDecorationProvider(model));

		const onEnablementChange = filterEvent(workspace.onDidChangeConfiguration, e => e.affectsConfiguration('git.decorations.enabled'));
		logger.debug(`constructor(Model=${Model}): onEnablementChange → ${onEnablementChange}`);
		onEnablementChange(this.update, this, this.disposables);
		this.update();
	}

	private update(): void {
		const config = workspace.getConfiguration('git');
		logger.debug(`update(): config → ${config}`);
		logger.debug('>>> Entering update()');
		const enabled = config.get<boolean>('decorations.enabled') === true;
		logger.info(`update(): enabled → ${enabled}`);
		if (this.enabled === enabled) {
			return;
		}

		if (enabled) {
			this.enable();
		} else {
			this.disable();
		}

		this.enabled = enabled;
		logger.debug(`update(): this.enabled → ${this.enabled}`);
	}

	private enable(): void {
		logger.debug('>>> Entering enable()');
		this.model.onDidOpenRepository(this.onDidOpenRepository, this, this.modelDisposables);
		this.model.onDidCloseRepository(this.onDidCloseRepository, this, this.modelDisposables);
		this.model.repositories.forEach(this.onDidOpenRepository, this);
		logger.debug('<<< Exiting enable()');
	}

	private disable(): void {
		logger.debug('>>> Entering disable()');
		this.modelDisposables = dispose(this.modelDisposables);
		this.providers.forEach(value => value.dispose());
		this.providers.clear();
		logger.debug('<<< Exiting disable()');
	}

	private onDidOpenRepository(repository: Repository): void {
		logger.debug(`>>> Entering onDidOpenRepository(repository=${repository})`);
		const providers = combinedDisposable([
			new GitDecorationProvider(repository),
			new GitIncomingChangesFileDecorationProvider(repository)
		]);

		this.providers.set(repository, providers);
		logger.debug(`<<< Exiting onDidOpenRepository(repository=${repository})`);
	}

	private onDidCloseRepository(repository: Repository): void {
		const provider = this.providers.get(repository);
		logger.debug(`onDidCloseRepository(repository=${repository}): provider → ${provider}`);

		if (provider) {
			logger.debug(`>>> Entering onDidCloseRepository(repository=${repository})`);
			provider.dispose();
			this.providers.delete(repository);
			logger.debug(`<<< Exiting onDidCloseRepository(repository=${repository})`);
		}
	}

	dispose(): void {
		this.disable();
		this.disposables = dispose(this.disposables);
	}
}
