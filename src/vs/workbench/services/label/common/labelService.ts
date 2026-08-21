consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { URI } from '../../../../base/common/uri.js';
import { IDisposable, Disposable, dispose } from '../../../../base/common/lifecycle.js';
import { posix, sep, win32 } from '../../../../base/common/path.js';
import { Emitter } from '../../../../base/common/event.js';
import { Extensions as WorkbenchExtensions, IWorkbenchContributionsRegistry, IWorkbenchContribution } from '../../../common/contributions.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { IWorkspaceContextService, IWorkspace, isWorkspace, ISingleFolderWorkspaceIdentifier, isSingleFolderWorkspaceIdentifier, isWorkspaceIdentifier, IWorkspaceIdentifier, toWorkspaceIdentifier, WORKSPACE_EXTENSION, isUntitledWorkspace, isTemporaryWorkspace } from '../../../../platform/workspace/common/workspace.js';
import { basenameOrAuthority, basename, joinPath, dirname } from '../../../../base/common/resources.js';
import { tildify, getPathLabel } from '../../../../base/common/labels.js';
import { ILabelService, ResourceLabelFormatter, ResourceLabelFormatting, IFormatterChangeEvent, Verbosity } from '../../../../platform/label/common/label.js';
import { ExtensionsRegistry } from '../../extensions/common/extensionsRegistry.js';
import { match } from '../../../../base/common/glob.js';
import { ILifecycleService, LifecyclePhase } from '../../lifecycle/common/lifecycle.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IPathService } from '../../path/common/pathService.js';
import { isProposedApiEnabled } from '../../extensions/common/extensions.js';
import { OperatingSystem, OS } from '../../../../base/common/platform.js';
import { IRemoteAgentService } from '../../remote/common/remoteAgentService.js';
import { Schemas } from '../../../../base/common/network.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { Memento } from '../../../common/memento.js';

const resourceLabelFormattersExtPoint = ExtensionsRegistry.registerExtensionPoint<ResourceLabelFormatter[]>({
	extensionPoint: 'resourceLabelFormatters',
	jsonSchema: {
		description: localize('vscode.extension.contributes.resourceLabelFormatters', 'Contributes resource label formatting rules.'),
		type: 'array',
		items: {
			type: 'object',
			required: ['scheme', 'formatting'],
			properties: {
				scheme: {
					type: 'string',
					description: localize('vscode.extension.contributes.resourceLabelFormatters.scheme', 'URI scheme on which to match the formatter on. For example "file". Simple glob patterns are supported.'),
				},
				authority: {
					type: 'string',
					description: localize('vscode.extension.contributes.resourceLabelFormatters.authority', 'URI authority on which to match the formatter on. Simple glob patterns are supported.'),
				},
				formatting: {
					description: localize('vscode.extension.contributes.resourceLabelFormatters.formatting', "Rules for formatting uri resource labels."),
					type: 'object',
					properties: {
						label: {
							type: 'string',
							description: localize('vscode.extension.contributes.resourceLabelFormatters.label', "Label rules to display. For example: myLabel:/${path}. ${path}, ${scheme}, ${authority} and ${authoritySuffix} are supported as variables.")
						},
						separator: {
							type: 'string',
							description: localize('vscode.extension.contributes.resourceLabelFormatters.separator', "Separator to be used in the uri label display. '/' or '\' as an example.")
						},
						stripPathStartingSeparator: {
							type: 'boolean',
							description: localize('vscode.extension.contributes.resourceLabelFormatters.stripPathStartingSeparator', "Controls whether `${path}` substitutions should have starting separator characters stripped.")
						},
						tildify: {
							type: 'boolean',
							description: localize('vscode.extension.contributes.resourceLabelFormatters.tildify', "Controls if the start of the uri label should be tildified when possible.")
						},
						workspaceSuffix: {
							type: 'string',
							description: localize('vscode.extension.contributes.resourceLabelFormatters.formatting.workspaceSuffix', "Suffix appended to the workspace label.")
						}
					}
				}
			}
		}
	}
});

const posixPathSeparatorRegexp = /\//g; // on Unix, backslash is a valid filename character
const winPathSeparatorRegexp = /[\\\/]/g; // on Windows, neither slash nor backslash are valid filename characters
const labelMatchingRegexp = /\$\{(scheme|authoritySuffix|authority|path|(query)\.(.+?))\}/g;

function hasDriveLetterIgnorePlatform(path: string): boolean {
	consoleObservableLogger.debug(`>>> Entering hasDriveLetterIgnorePlatform(path=${path})`);
	consoleObservableLogger.debug(`<<< Exiting hasDriveLetterIgnorePlatform(path=${path})`);
	return !!(path && path[2] === ':');
}

class ResourceLabelFormattersHandler implements IWorkbenchContribution {

	private readonly formattersDisposables = new Map<ResourceLabelFormatter, IDisposable>();

	constructor(@ILabelService labelService: ILabelService) {
		consoleObservableLogger.debug(`>>> Entering constructor(ILabelService=${ILabelService})`);
		resourceLabelFormattersExtPoint.setHandler((extensions, delta) => {
			for (const added of delta.added) {
				for (const untrustedFormatter of added.value) {

					// We cannot trust that the formatter as it comes from an extension
					// adheres to our interface, so for the required properties we fill
					// in some defaults if missing.

					const formatter = { ...untrustedFormatter };
					if (typeof formatter.formatting.label !== 'string') {
						formatter.formatting.label = '${authority}${path}';
					}
					if (typeof formatter.formatting.separator !== `string`) {
						formatter.formatting.separator = sep;
					}

					if (!isProposedApiEnabled(added.description, 'contribLabelFormatterWorkspaceTooltip') && formatter.formatting.workspaceTooltip) {
						formatter.formatting.workspaceTooltip = undefined; // workspaceTooltip is only proposed
					}

					this.formattersDisposables.set(formatter, labelService.registerFormatter(formatter));
				}
			}

			for (const removed of delta.removed) {
				for (const formatter of removed.value) {
					dispose(this.formattersDisposables.get(formatter));
					consoleObservableLogger.debug(`<<< Exiting constructor(ILabelService=${ILabelService})`);
				}
			}
		});
	}
}
Registry.as<IWorkbenchContributionsRegistry>(WorkbenchExtensions.Workbench).registerWorkbenchContribution(ResourceLabelFormattersHandler, LifecyclePhase.Restored);

const FORMATTER_CACHE_SIZE = 50;

interface IStoredFormatters {
	formatters?: ResourceLabelFormatter[];
	i?: number;
}

export class LabelService extends Disposable implements ILabelService {

	declare readonly _serviceBrand: undefined;

	private formatters: ResourceLabelFormatter[];

	private readonly _onDidChangeFormatters = this._register(new Emitter<IFormatterChangeEvent>({ leakWarningThreshold: 400, leakWarningName: 'LabelService._onDidChangeFormatters' }));
	readonly onDidChangeFormatters = this._onDidChangeFormatters.event;

	private readonly storedFormattersMemento: Memento<IStoredFormatters>;
	private readonly storedFormatters: IStoredFormatters;
	private os: OperatingSystem;
	private userHome: URI | undefined;

	constructor(
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
		@IWorkspaceContextService private readonly contextService: IWorkspaceContextService,
		@IPathService private readonly pathService: IPathService,
		@IRemoteAgentService private readonly remoteAgentService: IRemoteAgentService,
		@IStorageService storageService: IStorageService,
		@ILifecycleService lifecycleService: ILifecycleService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(environmentService=${environmentService},contextService=${contextService},pathService=${pathService},remoteAgentService=${remoteAgentService},storageService=${storageService},lifecycleService=${lifecycleService})`);

		// Find some meaningful defaults until the remote environment
		// is resolved, by taking the current OS we are running in
		// and by taking the local `userHome` if we run on a local
		// file scheme.
		this.os = OS;
		this.userHome = pathService.defaultUriScheme === Schemas.file ? this.pathService.userHome({ preferLocal: true }) : undefined;
		consoleObservableLogger.debug(`constructor(environmentService=${environmentService},contextService=${contextService},pathService=${pathService},remoteAgentService=${remoteAgentService},storageService=${storageService},lifecycleService=${lifecycleService}): this.os → ${this.os}`);

		const memento = this.storedFormattersMemento = new Memento('cachedResourceLabelFormatters2', storageService);
		consoleObservableLogger.debug(`constructor(environmentService=${environmentService},contextService=${contextService},pathService=${pathService},remoteAgentService=${remoteAgentService},storageService=${storageService},lifecycleService=${lifecycleService}): memento → ${memento}`);
		this.storedFormatters = memento.getMemento(StorageScope.PROFILE, StorageTarget.MACHINE);
		this.formatters = this.storedFormatters?.formatters?.slice() || [];

		// Remote environment is potentially long running
		this.resolveRemoteEnvironment();
		consoleObservableLogger.debug(`<<< Exiting constructor(environmentService=${environmentService},contextService=${contextService},pathService=${pathService},remoteAgentService=${remoteAgentService},storageService=${storageService},lifecycleService=${lifecycleService})`);
	}

	private async resolveRemoteEnvironment(): Promise<void> {
	consoleObservableLogger.debug('>>> Entering resolveRemoteEnvironment()');

		// OS
		const env = await this.remoteAgentService.getEnvironment();
		consoleObservableLogger.debug(`resolveRemoteEnvironment(): env → ${env}`);
		this.os = env?.os ?? OS;

		// User home
		this.userHome = await this.pathService.userHome();
		consoleObservableLogger.debug(`resolveRemoteEnvironment(): this.os → ${this.os}`);
	}

	findFormatting(resource: URI): ResourceLabelFormatting | undefined {
		let bestResult: ResourceLabelFormatter | undefined;

		for (const formatter of this.formatters) {
			consoleObservableLogger.debug(`>>> Entering findFormatting(resource=${resource})`);
			if (formatter.scheme === resource.scheme) {
				if (!formatter.authority && (!bestResult || formatter.priority)) {
					bestResult = formatter;
					continue;
				}

				if (!formatter.authority) {
					continue;
				}

				if (match(formatter.authority, resource.authority, { ignoreCase: true }) &&
					(
						!bestResult?.authority ||
						formatter.authority.length > bestResult.authority.length ||
						((formatter.authority.length === bestResult.authority.length) && formatter.priority)
					)
				) {
					bestResult = formatter;
				}
			consoleObservableLogger.debug(`<<< Exiting findFormatting(resource=${resource})`);
			}
		}

		consoleObservableLogger.debug(`findFormatting(resource=${resource}): bestResult → ${bestResult}`);
		return bestResult ? bestResult.formatting : undefined;
	}

	getUriLabel(resource: URI, options: { relative?: boolean; noPrefix?: boolean; separator?: '/' | '\\'; appendWorkspaceSuffix?: boolean } = {}): string {
		let formatting = this.findFormatting(resource);
		consoleObservableLogger.debug(`getUriLabel(resource=${resource},options=${options}): formatting → ${formatting}`);
		if (formatting && options.separator) {
			consoleObservableLogger.debug(`>>> Entering getUriLabel(resource=${resource},options=${options})`);
			// mixin separator if defined from the outside
			consoleObservableLogger.debug(`<<< Exiting getUriLabel(resource=${resource},options=${options})`);
			formatting = { ...formatting, separator: options.separator };
		}

		let label = this.doGetUriLabel(resource, formatting, options);

		// Without formatting we still need to support the separator
		// as provided in options (https://github.com/microsoft/vscode/issues/130019)
		if (!formatting && options.separator) {
			label = this.adjustPathSeparators(label, options.separator);
		}

		if (options.appendWorkspaceSuffix && formatting?.workspaceSuffix) {
			label = this.appendWorkspaceSuffix(label, resource);
		}

		consoleObservableLogger.debug(`getUriLabel(resource=${resource},options=${options}): label → ${label}`);
		return label;
	}

	private doGetUriLabel(resource: URI, formatting?: ResourceLabelFormatting, options: { relative?: boolean; noPrefix?: boolean } = {}): string {
		if (!formatting) {
			consoleObservableLogger.debug(`>>> Entering doGetUriLabel(resource=${resource},formatting=${formatting},options=${options})`);
			return getPathLabel(resource, {
				os: this.os,
				tildify: this.userHome ? { userHome: this.userHome } : undefined,
				relative: options.relative ? {
					noPrefix: options.noPrefix,
					getWorkspace: () => this.contextService.getWorkspace(),
					getWorkspaceFolder: resource => this.contextService.getWorkspaceFolder(resource)
				} : undefined
			});
		}

		// Relative label
		if (options.relative && this.contextService) {
			let folder = this.contextService.getWorkspaceFolder(resource);
			consoleObservableLogger.debug(`doGetUriLabel(resource=${resource},formatting=${formatting},options=${options}): folder → ${folder}`);
			if (!folder) {

				// It is possible that the resource we want to resolve the
				// workspace folder for is not using the same scheme as
				// the folders in the workspace, so we help by trying again
				// to resolve a workspace folder by trying again with a
				// scheme that is workspace contained.

				const workspace = this.contextService.getWorkspace();
				consoleObservableLogger.debug(`doGetUriLabel(resource=${resource},formatting=${formatting},options=${options}): workspace → ${workspace}`);
				const firstFolder = workspace.folders.at(0);
				consoleObservableLogger.debug(`doGetUriLabel(resource=${resource},formatting=${formatting},options=${options}): firstFolder → ${firstFolder}`);
				if (firstFolder && resource.scheme !== firstFolder.uri.scheme && resource.path.startsWith(posix.sep)) {
					folder = this.contextService.getWorkspaceFolder(firstFolder.uri.with({ path: resource.path }));
				}
			}

			if (folder) {
				const folderLabel = this.formatUri(folder.uri, formatting, options.noPrefix);
				consoleObservableLogger.debug(`doGetUriLabel(resource=${resource},formatting=${formatting},options=${options}): folderLabel → ${folderLabel}`);

				let relativeLabel = this.formatUri(resource, formatting, options.noPrefix);
				consoleObservableLogger.debug(`doGetUriLabel(resource=${resource},formatting=${formatting},options=${options}): relativeLabel → ${relativeLabel}`);
				let overlap = 0;
				while (relativeLabel[overlap] && relativeLabel[overlap] === folderLabel[overlap]) {
					overlap++;
				}

				if (!relativeLabel[overlap] || relativeLabel[overlap] === formatting.separator) {
					relativeLabel = relativeLabel.substring(1 + overlap);
				} else if (overlap === folderLabel.length && folder.uri.path === posix.sep) {
					relativeLabel = relativeLabel.substring(overlap);
				}

				// always show root basename if there are multiple folders
				const hasMultipleRoots = this.contextService.getWorkspace().folders.length > 1;
				consoleObservableLogger.debug(`doGetUriLabel(resource=${resource},formatting=${formatting},options=${options}): hasMultipleRoots → ${hasMultipleRoots}`);
				if (hasMultipleRoots && !options.noPrefix) {
					const rootName = folder?.name ?? basenameOrAuthority(folder.uri);
					consoleObservableLogger.debug(`doGetUriLabel(resource=${resource},formatting=${formatting},options=${options}): rootName → ${rootName}`);
					relativeLabel = relativeLabel ? `${rootName} • ${relativeLabel}` : rootName;
				}

				return relativeLabel;
			}
		}

		// Absolute label
		return this.formatUri(resource, formatting, options.noPrefix);
	}

	getUriBasenameLabel(resource: URI): string {
		const formatting = this.findFormatting(resource);
		consoleObservableLogger.debug(`getUriBasenameLabel(resource=${resource}): formatting → ${formatting}`);
		const label = this.doGetUriLabel(resource, formatting);
		consoleObservableLogger.debug(`getUriBasenameLabel(resource=${resource}): label → ${label}`);

		let pathLib: typeof win32 | typeof posix;
		if (formatting?.separator === win32.sep) {
			consoleObservableLogger.debug(`>>> Entering getUriBasenameLabel(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting getUriBasenameLabel(resource=${resource})`);
			pathLib = win32;
		} else if (formatting?.separator === posix.sep) {
			pathLib = posix;
		} else {
			pathLib = (this.os === OperatingSystem.Windows) ? win32 : posix;
		}

		consoleObservableLogger.debug(`getUriBasenameLabel(resource=${resource}): pathLib → ${pathLib}`);
		return pathLib.basename(label);
	}

	getWorkspaceLabel(workspace: IWorkspace | IWorkspaceIdentifier | ISingleFolderWorkspaceIdentifier | URI, options?: { verbose: Verbosity }): string {
		if (isWorkspace(workspace)) {
			consoleObservableLogger.debug(`>>> Entering getWorkspaceLabel(workspace=${workspace},options=${options})`);
			const identifier = toWorkspaceIdentifier(workspace);
			if (isSingleFolderWorkspaceIdentifier(identifier) || isWorkspaceIdentifier(identifier)) {
				consoleObservableLogger.debug(`getWorkspaceLabel(workspace=${workspace},options=${options}): identifier → ${identifier}`);
				return this.getWorkspaceLabel(identifier, options);
			}

			consoleObservableLogger.debug(`<<< Exiting getWorkspaceLabel(workspace=${workspace},options=${options})`);
			return '';
		}

		// Workspace: Single Folder (as URI)
		if (URI.isUri(workspace)) {
			return this.doGetSingleFolderWorkspaceLabel(workspace, options);
		}

		// Workspace: Single Folder (as workspace identifier)
		if (isSingleFolderWorkspaceIdentifier(workspace)) {
			return this.doGetSingleFolderWorkspaceLabel(workspace.uri, options);
		}

		// Workspace: Multi Root
		if (isWorkspaceIdentifier(workspace)) {
			return this.doGetWorkspaceLabel(workspace.configPath, options);
		}

		return '';
	}

	private doGetWorkspaceLabel(workspaceUri: URI, options?: { verbose: Verbosity }): string {

		// Workspace: Untitled
		if (isUntitledWorkspace(workspaceUri, this.environmentService)) {
			consoleObservableLogger.debug(`>>> Entering doGetWorkspaceLabel(workspaceUri=${workspaceUri},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting doGetWorkspaceLabel(workspaceUri=${workspaceUri},options=${options})`);
			return localize('untitledWorkspace', "Untitled (Workspace)");
		}

		// Workspace: Temporary
		if (isTemporaryWorkspace(workspaceUri)) {
			return localize('temporaryWorkspace', "Workspace");
		}

		// Workspace: Saved
		let filename = basename(workspaceUri);
		consoleObservableLogger.debug(`doGetWorkspaceLabel(workspaceUri=${workspaceUri},options=${options}): filename → ${filename}`);
		if (filename.endsWith(WORKSPACE_EXTENSION)) {
			filename = filename.substr(0, filename.length - WORKSPACE_EXTENSION.length - 1);
		}

		let label: string;
		switch (options?.verbose) {
			case Verbosity.SHORT:
				label = filename; // skip suffix for short label
				break;
			case Verbosity.LONG:
				label = localize('workspaceNameVerbose', "{0} (Workspace)", this.getUriLabel(joinPath(dirname(workspaceUri), filename)));
				break;
			case Verbosity.MEDIUM:
			default:
				label = localize('workspaceName', "{0} (Workspace)", filename);
				break;
		}

		if (options?.verbose === Verbosity.SHORT) {
			return label; // skip suffix for short label
		}

		return this.appendWorkspaceSuffix(label, workspaceUri);
	}

	private doGetSingleFolderWorkspaceLabel(folderUri: URI, options?: { verbose: Verbosity }): string {
		let label: string;
		switch (options?.verbose) {
			case Verbosity.LONG:
				label = this.getUriLabel(folderUri);
				break;
			case Verbosity.SHORT:
			case Verbosity.MEDIUM:
			default:
				label = basename(folderUri) || posix.sep;
			consoleObservableLogger.debug(`<<< Exiting doGetSingleFolderWorkspaceLabel(folderUri=${folderUri},options=${options})`);
				break;
		}

		if (options?.verbose === Verbosity.SHORT) {
			return label; // skip suffix for short label
		}

		return this.appendWorkspaceSuffix(label, folderUri);
	}

	getSeparator(scheme: string, authority?: string): '/' | '\\' {
		consoleObservableLogger.debug(`>>> Entering getSeparator(scheme=${scheme},authority=${authority})`);
		const formatter = this.findFormatting(URI.from({ scheme, authority }));
		consoleObservableLogger.debug(`getSeparator(scheme=${scheme},authority=${authority}): formatter → ${formatter}`);

		consoleObservableLogger.debug(`<<< Exiting getSeparator(scheme=${scheme},authority=${authority})`);
		return formatter?.separator || posix.sep;
	}

	getHostLabel(scheme: string, authority?: string): string {
		consoleObservableLogger.debug(`>>> Entering getHostLabel(scheme=${scheme},authority=${authority})`);
		const formatter = this.findFormatting(URI.from({ scheme, authority }));
		consoleObservableLogger.debug(`getHostLabel(scheme=${scheme},authority=${authority}): formatter → ${formatter}`);

		consoleObservableLogger.debug(`<<< Exiting getHostLabel(scheme=${scheme},authority=${authority})`);
		return formatter?.workspaceSuffix || authority || '';
	}

	getHostTooltip(scheme: string, authority?: string): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getHostTooltip(scheme=${scheme},authority=${authority})`);
		const formatter = this.findFormatting(URI.from({ scheme, authority }));
		consoleObservableLogger.debug(`getHostTooltip(scheme=${scheme},authority=${authority}): formatter → ${formatter}`);

		consoleObservableLogger.debug(`<<< Exiting getHostTooltip(scheme=${scheme},authority=${authority})`);
		return formatter?.workspaceTooltip;
	}

	registerCachedFormatter(formatter: ResourceLabelFormatter): IDisposable {
		const list = this.storedFormatters.formatters ??= [];

		let replace = list.findIndex(f => f.scheme === formatter.scheme && f.authority === formatter.authority);
		consoleObservableLogger.debug(`registerCachedFormatter(formatter=${formatter}): replace → ${replace}`);
		if (replace === -1 && list.length >= FORMATTER_CACHE_SIZE) {
			consoleObservableLogger.debug(`>>> Entering registerCachedFormatter(formatter=${formatter})`);
			consoleObservableLogger.debug(`<<< Exiting registerCachedFormatter(formatter=${formatter})`);
			replace = FORMATTER_CACHE_SIZE - 1; // at max capacity, replace the last element
		}

		if (replace === -1) {
			list.unshift(formatter);
		} else {
			for (let i = replace; i > 0; i--) {
				list[i] = list[i - 1];
			}
			list[0] = formatter;
		}

		this.storedFormattersMemento.saveMemento();

		return this.registerFormatter(formatter);
	}

	registerFormatter(formatter: ResourceLabelFormatter): IDisposable {
		this.formatters.push(formatter);
		this._onDidChangeFormatters.fire({ scheme: formatter.scheme });

		return {
			dispose: () => {
				consoleObservableLogger.debug(`>>> Entering registerFormatter(formatter=${formatter})`);
				this.formatters = this.formatters.filter(f => f !== formatter);
				this._onDidChangeFormatters.fire({ scheme: formatter.scheme });
			}
		};
	}

	private formatUri(resource: URI, formatting: ResourceLabelFormatting, forceNoTildify?: boolean): string {
		let label = formatting.label.replace(labelMatchingRegexp, (match, token, qsToken, qsValue) => {
			consoleObservableLogger.debug(`>>> Entering formatUri(resource=${resource},formatting=${formatting},forceNoTildify=${forceNoTildify})`);
			switch (token) {
				case 'scheme': return resource.scheme;
				case 'authority': return resource.authority;
				case 'authoritySuffix': {
					const i = resource.authority.indexOf('+');
					return i === -1 ? resource.authority : resource.authority.slice(i + 1);
				}
				case 'path': {
					let pathValue = resource.path;
					if (formatting.stripPathSegments) {
						let pos = 0;
						consoleObservableLogger.debug(`formatUri(resource=${resource},formatting=${formatting},forceNoTildify=${forceNoTildify}): pathValue → ${pathValue}`);
						consoleObservableLogger.debug(`formatUri(resource=${resource},formatting=${formatting},forceNoTildify=${forceNoTildify}): pos → ${pos}`);
						for (let i = 0; i < formatting.stripPathSegments; i++) {
							const next = pathValue.indexOf('/', pos + 1);
							consoleObservableLogger.debug(`formatUri(resource=${resource},formatting=${formatting},forceNoTildify=${forceNoTildify}): next → ${next}`);
							if (next === -1) {
								break;
							}
							pos = next;
						}
						pathValue = pathValue.substring(pos);
					}
					return formatting.stripPathStartingSeparator
						? pathValue.slice(pathValue[0] === formatting.separator ? 1 : 0)
						: pathValue;
				}
				default: {
					if (qsToken === 'query') {
						const { query } = resource;
						if (query && query[0] === '{' && query[query.length - 1] === '}') {
							try {
								return JSON.parse(query)[qsValue] || '';
							} catch { }
							consoleObservableLogger.error(`Exception in formatUri(resource=${resource},formatting=${formatting},forceNoTildify=${forceNoTildify}): (no error binding)`);
						}
					}

					return '';
				}
			consoleObservableLogger.debug(`<<< Exiting formatUri(resource=${resource},formatting=${formatting},forceNoTildify=${forceNoTildify})`);
			}
		});

		// convert \c:\something => C:\something
		if (formatting.normalizeDriveLetter && hasDriveLetterIgnorePlatform(label)) {
			label = label.charAt(1).toUpperCase() + label.substr(2);
		}

		if (formatting.tildify && !forceNoTildify) {
			if (this.userHome) {
				label = tildify(label, this.userHome.fsPath, this.os);
			}
		}

		if (formatting.authorityPrefix && resource.authority) {
			label = formatting.authorityPrefix + label;
		}

		return this.adjustPathSeparators(label, formatting.separator);
	}

	private adjustPathSeparators(label: string, separator: '/' | '\\' | ''): string {
		consoleObservableLogger.debug(`>>> Entering adjustPathSeparators(label=${label},separator=${separator})`);
		consoleObservableLogger.debug(`<<< Exiting adjustPathSeparators(label=${label},separator=${separator})`);
		return label.replace(this.os === OperatingSystem.Windows ? winPathSeparatorRegexp : posixPathSeparatorRegexp, separator);
	}

	private appendWorkspaceSuffix(label: string, uri: URI): string {
		consoleObservableLogger.debug(`>>> Entering appendWorkspaceSuffix(label=${label},uri=${uri})`);
		const formatting = this.findFormatting(uri);
		consoleObservableLogger.debug(`appendWorkspaceSuffix(label=${label},uri=${uri}): formatting → ${formatting}`);
		const suffix = formatting && (typeof formatting.workspaceSuffix === 'string') ? formatting.workspaceSuffix : undefined;
		consoleObservableLogger.debug(`appendWorkspaceSuffix(label=${label},uri=${uri}): suffix → ${suffix}`);

		consoleObservableLogger.debug(`<<< Exiting appendWorkspaceSuffix(label=${label},uri=${uri})`);
		return suffix ? `${label} [${suffix}]` : label;
	}
}

registerSingleton(ILabelService, LabelService, InstantiationType.Delayed);
