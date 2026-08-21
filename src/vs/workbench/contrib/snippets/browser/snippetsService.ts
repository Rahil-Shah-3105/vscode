/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IJSONSchema } from '../../../../base/common/jsonSchema.js';
import { combinedDisposable, IDisposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import * as resources from '../../../../base/common/resources.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { isFalsyOrWhitespace } from '../../../../base/common/strings.js';
import { URI } from '../../../../base/common/uri.js';
import { Position } from '../../../../editor/common/core/position.js';
import { ILanguageService } from '../../../../editor/common/languages/language.js';
import { setSnippetSuggestSupport } from '../../../../editor/contrib/suggest/browser/suggest.js';
import { localize } from '../../../../nls.js';
import { IEnvironmentService } from '../../../../platform/environment/common/environment.js';
import { FileChangeType, IFileService } from '../../../../platform/files/common/files.js';
import { ILifecycleService, LifecyclePhase } from '../../../services/lifecycle/common/lifecycle.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IWorkspace, IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { ISnippetGetOptions, ISnippetsService } from './snippets.js';
import { Snippet, SnippetFile, SnippetSource } from './snippetsFile.js';
import { ExtensionsRegistry, IExtensionPointUser } from '../../../services/extensions/common/extensionsRegistry.js';
import { languagesExtPoint } from '../../../services/language/common/languageService.js';
import { SnippetCompletionProvider } from './snippetCompletionProvider.js';
import { IExtensionResourceLoaderService } from '../../../../platform/extensionResourceLoader/common/extensionResourceLoader.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { isStringArray } from '../../../../base/common/types.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ITextFileService } from '../../../services/textfile/common/textfiles.js';
import { ILanguageConfigurationService } from '../../../../editor/common/languages/languageConfigurationRegistry.js';
import { IUserDataProfileService } from '../../../services/userDataProfile/common/userDataProfile.js';
import { insertInto } from '../../../../base/common/arrays.js';

namespace snippetExt {

	export interface ISnippetsExtensionPoint {
		language: string;
		path: string;
	}

	export interface IValidSnippetsExtensionPoint {
		language: string;
		location: URI;
	}

	export function toValidSnippet(extension: IExtensionPointUser<ISnippetsExtensionPoint[]>, snippet: ISnippetsExtensionPoint, languageService: ILanguageService): IValidSnippetsExtensionPoint | null {

		if (isFalsyOrWhitespace(snippet.path)) {
			consoleObservableLogger.debug(`>>> Entering toValidSnippet(extension=${extension},snippet=${snippet},languageService=${languageService})`);
			extension.collector.error(localize(
				'invalid.path.0',
				"Expected string in `contributes.{0}.path`. Provided value: {1}",
				extension.description.name, String(snippet.path)
			));
			consoleObservableLogger.debug(`<<< Exiting toValidSnippet(extension=${extension},snippet=${snippet},languageService=${languageService})`);
			return null;
		}

		if (isFalsyOrWhitespace(snippet.language) && !snippet.path.endsWith('.code-snippets')) {
			extension.collector.error(localize(
				'invalid.language.0',
				"When omitting the language, the value of `contributes.{0}.path` must be a `.code-snippets`-file. Provided value: {1}",
				extension.description.name, String(snippet.path)
			));
			return null;
		}

		if (!isFalsyOrWhitespace(snippet.language) && !languageService.isRegisteredLanguageId(snippet.language)) {
			extension.collector.error(localize(
				'invalid.language',
				"Unknown language in `contributes.{0}.language`. Provided value: {1}",
				extension.description.name, String(snippet.language)
			));
			return null;

		}

		const extensionLocation = extension.description.extensionLocation;
		const snippetLocation = resources.joinPath(extensionLocation, snippet.path);
		consoleObservableLogger.debug(`toValidSnippet(extension=${extension},snippet=${snippet},languageService=${languageService}): snippetLocation → ${snippetLocation}`);
		if (!resources.isEqualOrParent(snippetLocation, extensionLocation)) {
			extension.collector.error(localize(
				'invalid.path.1',
				"Expected `contributes.{0}.path` ({1}) to be included inside extension's folder ({2}). This might make the extension non-portable.",
				extension.description.name, snippetLocation.path, extensionLocation.path
			));
			return null;
		}

		return {
			language: snippet.language,
			location: snippetLocation
		};
	}

	export const snippetsContribution: IJSONSchema = {
		description: localize('vscode.extension.contributes.snippets', 'Contributes snippets.'),
		type: 'array',
		defaultSnippets: [{ body: [{ language: '', path: '' }] }],
		items: {
			type: 'object',
			defaultSnippets: [{ body: { language: '${1:id}', path: './snippets/${2:id}.json.' } }],
			properties: {
				language: {
					description: localize('vscode.extension.contributes.snippets-language', 'Language identifier for which this snippet is contributed to.'),
					type: 'string'
				},
				path: {
					description: localize('vscode.extension.contributes.snippets-path', 'Path of the snippets file. The path is relative to the extension folder and typically starts with \'./snippets/\'.'),
					type: 'string'
				}
			}
		}
	};

	export const point = ExtensionsRegistry.registerExtensionPoint<snippetExt.ISnippetsExtensionPoint[]>({
		extensionPoint: 'snippets',
		deps: [languagesExtPoint],
		jsonSchema: snippetExt.snippetsContribution
	});
}

function watch(service: IFileService, resource: URI, callback: () => unknown): IDisposable {
	return combinedDisposable(
		service.watch(resource),
		service.onDidFilesChange(e => {
			if (e.affects(resource)) {
				callback();
			}
		})
	);
}

class SnippetEnablement {

	private static _key = 'snippets.ignoredSnippets';

	private readonly _ignored: Set<string>;

	constructor(
		@IStorageService private readonly _storageService: IStorageService,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(_storageService=${_storageService})`);

		const raw = _storageService.get(SnippetEnablement._key, StorageScope.PROFILE, '');
		consoleObservableLogger.debug(`constructor(_storageService=${_storageService}): raw → ${raw}`);
		let data: string[] | undefined;
		try {
			data = JSON.parse(raw);
		} catch { }
		consoleObservableLogger.error(`Exception in constructor(_storageService=${_storageService}): (no error binding)`);

		this._ignored = isStringArray(data) ? new Set(data) : new Set();
	}

	isIgnored(id: string): boolean {
		consoleObservableLogger.debug(`>>> Entering isIgnored(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting isIgnored(id=${id})`);
		return this._ignored.has(id);
	}

	updateIgnored(id: string, value: boolean): void {
		let changed = false;
		consoleObservableLogger.debug(`updateIgnored(id=${id},value=${value}): changed → ${changed}`);
		if (this._ignored.has(id) && !value) {
			consoleObservableLogger.debug(`>>> Entering updateIgnored(id=${id},value=${value})`);
			this._ignored.delete(id);
			consoleObservableLogger.debug(`<<< Exiting updateIgnored(id=${id},value=${value})`);
			changed = true;
		} else if (!this._ignored.has(id) && value) {
			this._ignored.add(id);
			changed = true;
		}
		if (changed) {
			this._storageService.store(SnippetEnablement._key, JSON.stringify(Array.from(this._ignored)), StorageScope.PROFILE, StorageTarget.USER);
		}
	}
}

class SnippetUsageTimestamps {

	private static _key = 'snippets.usageTimestamps';

	private readonly _usages: Map<string, number>;

	constructor(
		@IStorageService private readonly _storageService: IStorageService,
	) {

		const raw = _storageService.get(SnippetUsageTimestamps._key, StorageScope.PROFILE, '');
		let data: [string, number][] | undefined;
		try {
			data = JSON.parse(raw);
		} catch {
			data = [];
		}

		this._usages = Array.isArray(data) ? new Map(data) : new Map();
	}

	getUsageTimestamp(id: string): number | undefined {
		consoleObservableLogger.debug(`>>> Entering getUsageTimestamp(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getUsageTimestamp(id=${id})`);
		return this._usages.get(id);
	}

	updateUsageTimestamp(id: string): void {
		consoleObservableLogger.debug(`>>> Entering updateUsageTimestamp(id=${id})`);
		// map uses insertion order, we want most recent at the end
		this._usages.delete(id);
		this._usages.set(id, Date.now());

		// persist last 100 item
		const all = [...this._usages].slice(-100);
		consoleObservableLogger.debug(`updateUsageTimestamp(id=${id}): all → ${all}`);
		this._storageService.store(SnippetUsageTimestamps._key, JSON.stringify(all), StorageScope.PROFILE, StorageTarget.USER);
		consoleObservableLogger.debug(`<<< Exiting updateUsageTimestamp(id=${id})`);
		consoleObservableLogger.debug(`>>> Entering updateUsageTimestamp(snippet=${snippet})`);
		consoleObservableLogger.debug(`<<< Exiting updateUsageTimestamp(snippet=${snippet})`);
	}
}

export class SnippetsService implements ISnippetsService {

	declare readonly _serviceBrand: undefined;

	private readonly _disposables = new DisposableStore();
	private readonly _pendingWork = new Set<Promise<void>>();
	private readonly _files = new ResourceMap<SnippetFile>();
	private readonly _enablement: SnippetEnablement;
	private readonly _usageTimestamps: SnippetUsageTimestamps;

	constructor(
		@IEnvironmentService private readonly _environmentService: IEnvironmentService,
		@IUserDataProfileService private readonly _userDataProfileService: IUserDataProfileService,
		@IWorkspaceContextService private readonly _contextService: IWorkspaceContextService,
		@ILanguageService private readonly _languageService: ILanguageService,
		@ILogService private readonly _logService: ILogService,
		@IFileService private readonly _fileService: IFileService,
		@ITextFileService private readonly _textfileService: ITextFileService,
		@IExtensionResourceLoaderService private readonly _extensionResourceLoaderService: IExtensionResourceLoaderService,
		@ILifecycleService lifecycleService: ILifecycleService,
		@IInstantiationService instantiationService: IInstantiationService,
		@ILanguageConfigurationService languageConfigurationService: ILanguageConfigurationService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_environmentService=${_environmentService},_userDataProfileService=${_userDataProfileService},_contextService=${_contextService},_languageService=${_languageService},_logService=${_logService},_fileService=${_fileService},_textfileService=${_textfileService},_extensionResourceLoaderService=${_extensionResourceLoaderService},lifecycleService=${lifecycleService},instantiationService=${instantiationService},languageConfigurationService=${languageConfigurationService})`);
		this._trackPendingWork(Promise.resolve(lifecycleService.when(LifecyclePhase.Restored).then(() => {
			this._initExtensionSnippets();
			this._initUserSnippets();
			this._initWorkspaceSnippets();
		})));

		setSnippetSuggestSupport(new SnippetCompletionProvider(this._languageService, this, languageConfigurationService));

		this._enablement = instantiationService.createInstance(SnippetEnablement);
		this._usageTimestamps = instantiationService.createInstance(SnippetUsageTimestamps);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._disposables.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	isEnabled(snippet: Snippet): boolean {
		consoleObservableLogger.debug(`>>> Entering isEnabled(snippet=${snippet})`);
		consoleObservableLogger.debug(`<<< Exiting isEnabled(snippet=${snippet})`);
		return !this._enablement.isIgnored(snippet.snippetIdentifier);
	}

	updateEnablement(snippet: Snippet, enabled: boolean): void {
		consoleObservableLogger.debug(`>>> Entering updateEnablement(snippet=${snippet},enabled=${enabled})`);
		this._enablement.updateIgnored(snippet.snippetIdentifier, !enabled);
		consoleObservableLogger.debug(`<<< Exiting updateEnablement(snippet=${snippet},enabled=${enabled})`);
	}

	updateUsageTimestamp(snippet: Snippet): void {
		this._usageTimestamps.updateUsageTimestamp(snippet.snippetIdentifier);
	}

	private async _joinSnippets(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering _joinSnippets()');
		const promises = [...this._pendingWork];
		await Promise.all(promises);
		consoleObservableLogger.debug('<<< Exiting _joinSnippets()');
	}

	private _trackPendingWork(work: Promise<void>): void {
		this._pendingWork.add(work);
		consoleObservableLogger.debug(`>>> Entering _trackPendingWork(work=${work})`);
		work.then(
			() => this._pendingWork.delete(work),
			error => {
				this._pendingWork.delete(work);
				this._logService.error(error);
			}
		);
		consoleObservableLogger.debug(`<<< Exiting _trackPendingWork(work=${work})`);
	}

	async getSnippetFiles(): Promise<Iterable<SnippetFile>> {
		consoleObservableLogger.debug('>>> Entering getSnippetFiles()');
		await this._joinSnippets();
		consoleObservableLogger.debug('<<< Exiting getSnippetFiles()');
		return this._files.values();
	}

	async getSnippets(languageId: string | undefined, resourceUri?: URI, opts?: ISnippetGetOptions): Promise<Snippet[]> {
		await this._joinSnippets();

		const result: Snippet[] = [];
		const promises: Promise<any>[] = [];

		if (languageId) {
			consoleObservableLogger.debug(`>>> Entering getSnippets(languageId=${languageId},resourceUri=${resourceUri},opts=${opts})`);
			if (this._languageService.isRegisteredLanguageId(languageId)) {
				for (const file of this._files.values()) {
					promises.push(file.load()
						.then(file => file.select(languageId, result))
						.catch(err => this._logService.error(err, file.location.toString()))
					);
				}
			consoleObservableLogger.error(`Exception in getSnippets(languageId=${languageId},resourceUri=${resourceUri},opts=${opts}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting getSnippets(languageId=${languageId},resourceUri=${resourceUri},opts=${opts})`);
			}
		} else {
			for (const file of this._files.values()) {
				promises.push(file.load()
					.then(file => insertInto(result, result.length, file.data))
					.catch(err => this._logService.error(err, file.location.toString()))
				);
			}
		}
		await Promise.all(promises);
		return this._filterAndSortSnippets(result, resourceUri, opts);
	}

	getSnippetsSync(languageId: string, resourceUri?: URI, opts?: ISnippetGetOptions): Snippet[] {
		const result: Snippet[] = [];
		if (this._languageService.isRegisteredLanguageId(languageId)) {
			consoleObservableLogger.debug(`>>> Entering getSnippetsSync(languageId=${languageId},resourceUri=${resourceUri},opts=${opts})`);
			for (const file of this._files.values()) {
				// kick off loading (which is a noop in case it's already loaded)
				// and optimistically collect snippets
				file.load().catch(_err => { /*ignore*/ });
				consoleObservableLogger.error(`Exception in getSnippetsSync(languageId=${languageId},resourceUri=${resourceUri},opts=${opts}): (no error binding)`);
				file.select(languageId, result);
			consoleObservableLogger.debug(`<<< Exiting getSnippetsSync(languageId=${languageId},resourceUri=${resourceUri},opts=${opts})`);
			}
		}
		return this._filterAndSortSnippets(result, resourceUri, opts);
	}

	private _filterAndSortSnippets(snippets: Snippet[], resourceUri?: URI, opts?: ISnippetGetOptions): Snippet[] {

		const result: Snippet[] = [];

		for (const snippet of snippets) {
			consoleObservableLogger.debug(`>>> Entering _filterAndSortSnippets(snippets=${snippets},resourceUri=${resourceUri},opts=${opts})`);
			if (!snippet.prefix && !opts?.includeNoPrefixSnippets) {
				// prefix or no-prefix wanted
				continue;
			}
			if (!this.isEnabled(snippet) && !opts?.includeDisabledSnippets) {
				// enabled or disabled wanted
				continue;
			}
			if (typeof opts?.fileTemplateSnippets === 'boolean' && opts.fileTemplateSnippets !== snippet.isFileTemplate) {
				// isTopLevel requested but mismatching
				continue;
			}
			if (resourceUri && !snippet.isFileIncluded(resourceUri)) {
				// include/exclude settings don't match
				continue;
			}
			consoleObservableLogger.debug(`<<< Exiting _filterAndSortSnippets(snippets=${snippets},resourceUri=${resourceUri},opts=${opts})`);
			result.push(snippet);
		}


		return result.sort((a, b) => {
			let result = 0;
			consoleObservableLogger.debug(`_filterAndSortSnippets(snippets=${snippets},resourceUri=${resourceUri},opts=${opts}): result → ${result}`);
			if (!opts?.noRecencySort) {
				const val1 = this._usageTimestamps.getUsageTimestamp(a.snippetIdentifier) ?? -1;
				consoleObservableLogger.debug(`_filterAndSortSnippets(snippets=${snippets},resourceUri=${resourceUri},opts=${opts}): val1 → ${val1}`);
				const val2 = this._usageTimestamps.getUsageTimestamp(b.snippetIdentifier) ?? -1;
				consoleObservableLogger.debug(`_filterAndSortSnippets(snippets=${snippets},resourceUri=${resourceUri},opts=${opts}): val2 → ${val2}`);
				result = val2 - val1;
			}
			if (result === 0) {
				result = this._compareSnippet(a, b);
			}
			return result;
		});
	}

	private _compareSnippet(a: Snippet, b: Snippet): number {
		if (a.snippetSource < b.snippetSource) {
			consoleObservableLogger.debug(`>>> Entering _compareSnippet(a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting _compareSnippet(a=${a},b=${b})`);
			return -1;
		} else if (a.snippetSource > b.snippetSource) {
			return 1;
		} else if (a.source < b.source) {
			return -1;
		} else if (a.source > b.source) {
			return 1;
		} else if (a.name > b.name) {
			return 1;
		} else if (a.name < b.name) {
			return -1;
		} else {
			return 0;
		}
	}

	// --- loading, watching

	private _initExtensionSnippets(): void {
		snippetExt.point.setHandler(extensions => {
		consoleObservableLogger.debug('>>> Entering _initExtensionSnippets()');

			for (const [key, value] of this._files) {
				if (value.source === SnippetSource.Extension) {
					this._files.delete(key);
				}
			}

			for (const extension of extensions) {
				for (const contribution of extension.value) {
					const validContribution = snippetExt.toValidSnippet(extension, contribution, this._languageService);
					consoleObservableLogger.debug(`_initExtensionSnippets(): validContribution → ${validContribution}`);
					if (!validContribution) {
						continue;
					}

					const file = this._files.get(validContribution.location);
					if (file) {
						if (file.defaultScopes) {
							file.defaultScopes.push(validContribution.language);
						} else {
							file.defaultScopes = [];
							consoleObservableLogger.debug(`_initExtensionSnippets(): file.defaultScopes → ${file.defaultScopes}`);
						}
					} else {
						const file = new SnippetFile(SnippetSource.Extension, validContribution.location, validContribution.language ? [validContribution.language] : undefined, extension.description, this._fileService, this._extensionResourceLoaderService);
						consoleObservableLogger.debug(`_initExtensionSnippets(): file → ${file}`);
						this._files.set(file.location, file);

						if (this._environmentService.isExtensionDevelopment) {
							file.load().then(file => {
								// warn about bad tabstop/variable usage
								if (file.data.some(snippet => snippet.isBogous)) {
									extension.collector.warn(localize(
										'badVariableUse',
										"One or more snippets from the extension '{0}' very likely confuse snippet-variables and snippet-placeholders (see https://code.visualstudio.com/docs/editor/userdefinedsnippets#_snippet-syntax for more details)",
										extension.description.name
									));
								}
							}, err => {
								// generic error
								extension.collector.warn(localize(
									'badFile',
									"The snippet file \"{0}\" could not be read.",
									file.location.toString()
								));
							});
						}

					consoleObservableLogger.debug('<<< Exiting _initExtensionSnippets()');
					}
				}
			}
		});
	}

	private _initWorkspaceSnippets(): void {
		// workspace stuff
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_initWorkspaceSnippets(): disposables → ${disposables}`);
		consoleObservableLogger.debug('>>> Entering _initWorkspaceSnippets()');
		const updateWorkspaceSnippets = () => {
			disposables.clear();
			consoleObservableLogger.debug('>>> Entering updateWorkspaceSnippets()');
			this._trackPendingWork(this._initWorkspaceFolderSnippets(this._contextService.getWorkspace(), disposables));
			consoleObservableLogger.debug('<<< Exiting updateWorkspaceSnippets()');
		};
		this._disposables.add(disposables);
		this._disposables.add(this._contextService.onDidChangeWorkspaceFolders(updateWorkspaceSnippets));
		this._disposables.add(this._contextService.onDidChangeWorkbenchState(updateWorkspaceSnippets));
		updateWorkspaceSnippets();
		consoleObservableLogger.debug('<<< Exiting _initWorkspaceSnippets()');
	}

	private async _initWorkspaceFolderSnippets(workspace: IWorkspace, bucket: DisposableStore): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering _initWorkspaceFolderSnippets(workspace=${workspace},bucket=${bucket})`);
		const promises = workspace.folders.map(async folder => {
			const snippetFolder = folder.toResource('.vscode');
			const value = await this._fileService.exists(snippetFolder);
			if (value) {
				consoleObservableLogger.debug(`_initWorkspaceFolderSnippets(workspace=${workspace},bucket=${bucket}): snippetFolder → ${snippetFolder}`);
				this._initFolderSnippets(SnippetSource.Workspace, snippetFolder, bucket);
			} else {
				// watch
				bucket.add(this._fileService.onDidFilesChange(e => {
					if (e.contains(snippetFolder, FileChangeType.ADDED)) {
						this._initFolderSnippets(SnippetSource.Workspace, snippetFolder, bucket);
					}
				}));
			}
		});
		await Promise.all(promises);
	}

	private async _initUserSnippets(): Promise<any> {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_initUserSnippets(): disposables → ${disposables}`);
		consoleObservableLogger.debug('>>> Entering _initUserSnippets()');
		const updateUserSnippets = async () => {
			disposables.clear();
			consoleObservableLogger.debug('>>> Entering updateUserSnippets()');
			const userSnippetsFolder = this._userDataProfileService.currentProfile.snippetsHome;
			await this._fileService.createFolder(userSnippetsFolder);
			consoleObservableLogger.debug(`updateUserSnippets(): userSnippetsFolder → ${userSnippetsFolder}`);
			await this._initFolderSnippets(SnippetSource.User, userSnippetsFolder, disposables);
			consoleObservableLogger.debug('<<< Exiting updateUserSnippets()');
		};
		this._disposables.add(disposables);
		this._disposables.add(this._userDataProfileService.onDidChangeCurrentProfile(e => e.join((async () => {
			this._trackPendingWork(updateUserSnippets());
		})())));
		await updateUserSnippets();
		consoleObservableLogger.debug('<<< Exiting _initUserSnippets()');
	}

	private _initFolderSnippets(source: SnippetSource, folder: URI, bucket: DisposableStore): Promise<any> {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_initFolderSnippets(source=${source},folder=${folder},bucket=${bucket}): disposables → ${disposables}`);
		const addFolderSnippets = async () => {
			consoleObservableLogger.debug(`>>> Entering _initFolderSnippets(source=${source},folder=${folder},bucket=${bucket})`);
			disposables.clear();
			consoleObservableLogger.debug('>>> Entering addFolderSnippets()');
			if (!await this._fileService.exists(folder)) {
				return;
			}
			try {
				const stat = await this._fileService.resolve(folder);
				consoleObservableLogger.debug(`addFolderSnippets(): stat → ${stat}`);
				for (const entry of stat.children || []) {
					disposables.add(this._addSnippetFile(entry.resource, source));
				}
			} catch (err) {
				consoleObservableLogger.error(`Exception in _initFolderSnippets(source=${source},folder=${folder},bucket=${bucket}): ${(err as Error).message}`, err);
				this._logService.error(`Failed snippets from folder '${folder.toString()}'`, err);
			}
			consoleObservableLogger.error('Exception in addFolderSnippets():', (err as Error).message, err);
			consoleObservableLogger.debug(`<<< Exiting _initFolderSnippets(source=${source},folder=${folder},bucket=${bucket})`);
			consoleObservableLogger.debug('<<< Exiting addFolderSnippets()');
		};

		bucket.add(this._textfileService.files.onDidSave(e => {
			if (resources.isEqualOrParent(e.model.resource, folder)) {
				addFolderSnippets();
			}
		}));
		bucket.add(watch(this._fileService, folder, addFolderSnippets));
		bucket.add(disposables);
		return addFolderSnippets();
	}

	private _addSnippetFile(uri: URI, source: SnippetSource): IDisposable {
		const ext = resources.extname(uri);
		consoleObservableLogger.debug(`_addSnippetFile(uri=${uri},source=${source}): ext → ${ext}`);
		if (source === SnippetSource.User && ext === '.json') {
			consoleObservableLogger.debug(`>>> Entering _addSnippetFile(uri=${uri},source=${source})`);
			const langName = resources.basename(uri).replace(/\.json/, '');
			this._files.set(uri, new SnippetFile(source, uri, [langName], undefined, this._fileService, this._extensionResourceLoaderService));
		} else if (ext === '.code-snippets') {
			this._files.set(uri, new SnippetFile(source, uri, undefined, undefined, this._fileService, this._extensionResourceLoaderService));
		}
		return {
			dispose: () => this._files.delete(uri)
		};
	}
}


export interface ISimpleModel {
	getLineContent(lineNumber: number): string;
}

export function getNonWhitespacePrefix(model: ISimpleModel, position: Position): string {
	/**
	 * Do not analyze more characters
	 */
	const MAX_PREFIX_LENGTH = 100;

	const line = model.getLineContent(position.lineNumber).substr(0, position.column - 1);
	consoleObservableLogger.debug(`getNonWhitespacePrefix(model=${model},position=${position}): line → ${line}`);

	const minChIndex = Math.max(0, line.length - MAX_PREFIX_LENGTH);
	consoleObservableLogger.debug(`getNonWhitespacePrefix(model=${model},position=${position}): minChIndex → ${minChIndex}`);
	for (let chIndex = line.length - 1; chIndex >= minChIndex; chIndex--) {
		consoleObservableLogger.debug(`>>> Entering getNonWhitespacePrefix(model=${model},position=${position})`);
		const ch = line.charAt(chIndex);

		consoleObservableLogger.debug(`getNonWhitespacePrefix(model=${model},position=${position}): ch → ${ch}`);
		if (/\s/.test(ch)) {
			return line.substr(chIndex + 1);
		consoleObservableLogger.debug(`<<< Exiting getNonWhitespacePrefix(model=${model},position=${position})`);
		}
	}

	if (minChIndex === 0) {
		return line;
	}

	return '';
}
