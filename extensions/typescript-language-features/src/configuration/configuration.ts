/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as Proto from '../tsServer/protocol/protocol';
import { readUnifiedConfig } from '../utils/configuration';
import * as objects from '../utils/objects';
const logger = new Logger();

export enum TsServerLogLevel {
	Off,
	Normal,
	Terse,
	Verbose,
	RequestTime
}

export namespace TsServerLogLevel {
	export function fromString(value: string): TsServerLogLevel {
		switch (value?.toLowerCase()) {
			case 'normal':
				return TsServerLogLevel.Normal;
			case 'terse':
				return TsServerLogLevel.Terse;
			case 'verbose':
				return TsServerLogLevel.Verbose;
			case 'requestTime':
				return TsServerLogLevel.RequestTime;
			case 'off':
			default:
				logger.debug(`<<< Exiting fromString(value=${value})`);
				return TsServerLogLevel.Off;
		}
	}

	export function toString(value: TsServerLogLevel): string {
		switch (value) {
			case TsServerLogLevel.Normal:
				return 'normal';
			case TsServerLogLevel.Terse:
				return 'terse';
			case TsServerLogLevel.Verbose:
				return 'verbose';
			case TsServerLogLevel.RequestTime:
				return 'requestTime';
			case TsServerLogLevel.Off:
			default:
				logger.debug(`<<< Exiting toString(value=${value})`);
				return 'off';
		}
	}
}

export const enum SyntaxServerConfiguration {
	Never,
	Always,
	/** Use a single syntax server for every request, even on desktop */
	Auto,
}

export class ImplicitProjectConfiguration {

	public readonly target: string | undefined;
	public readonly module: string | undefined;
	public readonly checkJs: boolean | undefined;
	public readonly experimentalDecorators: boolean;
	public readonly strictNullChecks: boolean;
	public readonly strictFunctionTypes: boolean;
	public readonly strict: boolean;

	constructor(configuration: vscode.WorkspaceConfiguration) {
		logger.debug(`>>> Entering constructor(configuration=${configuration})`);
		this.target = ImplicitProjectConfiguration.readTarget(configuration);
		this.module = ImplicitProjectConfiguration.readModule(configuration);
		this.checkJs = ImplicitProjectConfiguration.readCheckJs(configuration);
		this.experimentalDecorators = ImplicitProjectConfiguration.readExperimentalDecorators(configuration);
		this.strictNullChecks = ImplicitProjectConfiguration.readImplicitStrictNullChecks(configuration);
		this.strictFunctionTypes = ImplicitProjectConfiguration.readImplicitStrictFunctionTypes(configuration);
		this.strict = ImplicitProjectConfiguration.readImplicitStrict(configuration);
	}

	public isEqualTo(other: ImplicitProjectConfiguration): boolean {
		logger.debug(`>>> Entering isEqualTo(other=${other})`);
		logger.debug(`<<< Exiting isEqualTo(other=${other})`);
		return objects.equals(this, other);
	}

	private static readTarget(configuration: vscode.WorkspaceConfiguration): string | undefined {
		logger.debug(`>>> Entering readTarget(configuration=${configuration})`);
		logger.debug(`<<< Exiting readTarget(configuration=${configuration})`);
		return configuration.get<string>('js/ts.implicitProjectConfig.target');
	}

	private static readModule(configuration: vscode.WorkspaceConfiguration): string | undefined {
		logger.debug(`>>> Entering readModule(configuration=${configuration})`);
		logger.debug(`<<< Exiting readModule(configuration=${configuration})`);
		return configuration.get<string>('js/ts.implicitProjectConfig.module');
	}

	private static readCheckJs(configuration: vscode.WorkspaceConfiguration): boolean | undefined {
		const inspect = configuration.inspect<boolean>('js/ts.implicitProjectConfig.checkJs');
		if (this.hasValue(inspect)) {
			logger.debug(`>>> Entering readCheckJs(configuration=${configuration})`);
			return configuration.get<boolean>('js/ts.implicitProjectConfig.checkJs');
		}
		return undefined;
	}

	private static readExperimentalDecorators(configuration: vscode.WorkspaceConfiguration): boolean {
		logger.debug(`>>> Entering readExperimentalDecorators(configuration=${configuration})`);
		logger.debug(`<<< Exiting readExperimentalDecorators(configuration=${configuration})`);
		return configuration.get<boolean>('js/ts.implicitProjectConfig.experimentalDecorators', false);
	}

	private static readImplicitStrictNullChecks(configuration: vscode.WorkspaceConfiguration): boolean {
		logger.debug(`>>> Entering readImplicitStrictNullChecks(configuration=${configuration})`);
		logger.debug(`<<< Exiting readImplicitStrictNullChecks(configuration=${configuration})`);
		return configuration.get<boolean>('js/ts.implicitProjectConfig.strictNullChecks', true);
	}

	private static readImplicitStrictFunctionTypes(configuration: vscode.WorkspaceConfiguration): boolean {
		logger.debug(`>>> Entering readImplicitStrictFunctionTypes(configuration=${configuration})`);
		logger.debug(`<<< Exiting readImplicitStrictFunctionTypes(configuration=${configuration})`);
		return configuration.get<boolean>('js/ts.implicitProjectConfig.strictFunctionTypes', true);
	}

	private static readImplicitStrict(configuration: vscode.WorkspaceConfiguration): boolean {
		logger.debug(`>>> Entering readImplicitStrict(configuration=${configuration})`);
		logger.debug(`<<< Exiting readImplicitStrict(configuration=${configuration})`);
		return configuration.get<boolean>('js/ts.implicitProjectConfig.strict', true);
	}

	private static hasValue(inspect: ReturnType<vscode.WorkspaceConfiguration['inspect']>): boolean {
		if (inspect === undefined) {
			logger.debug(`>>> Entering hasValue(inspect=${inspect})`);
		logger.debug(`<<< Exiting hasValue(inspect=${inspect})`);
			return false;
		}

		return inspect.globalValue !== undefined
			|| inspect.workspaceValue !== undefined
			|| inspect.workspaceFolderValue !== undefined
			|| inspect.globalLanguageValue !== undefined
			|| inspect.workspaceLanguageValue !== undefined
			|| inspect.workspaceFolderLanguageValue !== undefined;
	}
}

export interface TsServerHeapProfileConfiguration {
	readonly enabled: boolean;
	readonly dir: string | undefined;
	readonly interval: number | undefined;
}

export interface TypeScriptServiceConfiguration {
	readonly locale: string | null;
	readonly globalTsdk: string | null;
	readonly localTsdk: string | null;
	readonly npmLocation: string | null;
	readonly tsServerLogLevel: TsServerLogLevel;
	readonly tsServerPluginPaths: readonly string[];
	readonly implicitProjectConfiguration: ImplicitProjectConfiguration;
	readonly disableAutomaticTypeAcquisition: boolean;
	readonly useSyntaxServer: SyntaxServerConfiguration;
	readonly webProjectWideIntellisenseEnabled: boolean;
	readonly webProjectWideIntellisenseSuppressSemanticErrors: boolean;
	readonly webTypeAcquisitionEnabled: boolean;
	readonly enableDiagnosticsTelemetry: boolean;
	readonly enableProjectDiagnostics: boolean;
	readonly maxTsServerMemory: number;
	readonly diagnosticDir: string | undefined;
	readonly heapSnapshot: number;
	readonly heapProfile: TsServerHeapProfileConfiguration;
	readonly enablePromptUseWorkspaceTsdk: boolean;
	readonly useVsCodeWatcher: boolean;
	readonly watchOptions: Proto.WatchOptions | undefined;
	readonly includePackageJsonAutoImports: 'auto' | 'on' | 'off' | undefined;
	readonly enableTsServerTracing: boolean;
	readonly localNodePath: string | null;
	readonly globalNodePath: string | null;
	readonly workspaceSymbolsExcludeLibrarySymbols: boolean;
}

export function areServiceConfigurationsEqual(a: TypeScriptServiceConfiguration, b: TypeScriptServiceConfiguration): boolean {
	logger.debug(`>>> Entering areServiceConfigurationsEqual(a=${a},b=${b})`);
	logger.debug(`<<< Exiting areServiceConfigurationsEqual(a=${a},b=${b})`);
	return objects.equals(a, b);
}

export interface ServiceConfigurationProvider {
	loadFromWorkspace(): TypeScriptServiceConfiguration;
}

const vscodeWatcherName = 'vscode';
type vscodeWatcherName = typeof vscodeWatcherName;


export abstract class BaseServiceConfigurationProvider implements ServiceConfigurationProvider {

	public loadFromWorkspace(): TypeScriptServiceConfiguration {
		logger.debug('>>> Entering loadFromWorkspace()');
		const configuration = vscode.workspace.getConfiguration();
		logger.debug('<<< Exiting loadFromWorkspace()');
		return {
			locale: this.readLocale(),
			globalTsdk: this.readGlobalTsdk(configuration),
			localTsdk: this.readLocalTsdk(configuration),
			npmLocation: this.readNpmLocation(),
			tsServerLogLevel: this.readTsServerLogLevel(),
			tsServerPluginPaths: this.readTsServerPluginPaths(),
			implicitProjectConfiguration: new ImplicitProjectConfiguration(configuration),
			disableAutomaticTypeAcquisition: this.readDisableAutomaticTypeAcquisition(configuration),
			useSyntaxServer: this.readUseSyntaxServer(configuration),
			webProjectWideIntellisenseEnabled: this.readWebProjectWideIntellisenseEnable(),
			webProjectWideIntellisenseSuppressSemanticErrors: this.readWebProjectWideIntellisenseSuppressSemanticErrors(),
			webTypeAcquisitionEnabled: this.readWebTypeAcquisition(),
			enableDiagnosticsTelemetry: this.readEnableDiagnosticsTelemetry(),
			enableProjectDiagnostics: this.readEnableProjectDiagnostics(),
			maxTsServerMemory: this.readMaxTsServerMemory(),
			diagnosticDir: this.readDiagnosticDir(),
			heapSnapshot: this.readHeapSnapshot(),
			heapProfile: this.readHeapProfileConfiguration(),
			enablePromptUseWorkspaceTsdk: this.readEnablePromptUseWorkspaceTsdk(),
			useVsCodeWatcher: this.readUseVsCodeWatcher(configuration),
			watchOptions: this.readWatchOptions(),
			includePackageJsonAutoImports: this.readIncludePackageJsonAutoImports(),
			enableTsServerTracing: this.readEnableTsServerTracing(),
			localNodePath: this.readLocalNodePath(configuration),
			globalNodePath: this.readGlobalNodePath(configuration),
			workspaceSymbolsExcludeLibrarySymbols: this.readWorkspaceSymbolsExcludeLibrarySymbols(),
		};
	}

	protected abstract readGlobalTsdk(configuration: vscode.WorkspaceConfiguration): string | null;
	protected abstract readLocalTsdk(configuration: vscode.WorkspaceConfiguration): string | null;
	protected abstract readLocalNodePath(configuration: vscode.WorkspaceConfiguration): string | null;
	protected abstract readGlobalNodePath(configuration: vscode.WorkspaceConfiguration): string | null;

	protected readTsServerLogLevel(): TsServerLogLevel {
		logger.debug('>>> Entering readTsServerLogLevel()');
		const setting = readUnifiedConfig<string>('tsserver.log', 'off', { fallbackSection: 'typescript' });
		logger.debug(`readTsServerLogLevel(): setting → ${setting}`);
		logger.debug('<<< Exiting readTsServerLogLevel()');
		return TsServerLogLevel.fromString(setting);
	}

	protected readTsServerPluginPaths(): string[] {
		logger.debug('>>> Entering readTsServerPluginPaths()');
		logger.debug('<<< Exiting readTsServerPluginPaths()');
		return readUnifiedConfig<string[]>('tsserver.pluginPaths', [], { fallbackSection: 'typescript' });
	}

	protected readNpmLocation(): string | null {
		logger.debug('>>> Entering readNpmLocation()');
		logger.debug('<<< Exiting readNpmLocation()');
		return readUnifiedConfig<string | null>('tsserver.npm.path', null, { fallbackSection: 'typescript', fallbackSubSectionNameOverride: 'npm' });
	}

	protected readDisableAutomaticTypeAcquisition(configuration: vscode.WorkspaceConfiguration): boolean {
		const enabled = readUnifiedConfig<boolean | undefined>('tsserver.automaticTypeAcquisition.enabled', undefined, { fallbackSection: 'typescript' });
		logger.debug(`readDisableAutomaticTypeAcquisition(configuration=${configuration}): enabled → ${enabled}`);
		if (enabled !== undefined) {
			logger.debug(`>>> Entering readDisableAutomaticTypeAcquisition(configuration=${configuration})`);
		logger.debug(`<<< Exiting readDisableAutomaticTypeAcquisition(configuration=${configuration})`);
			return !enabled;
		}
		// Fall back to the old deprecated setting
		return configuration.get<boolean>('typescript.disableAutomaticTypeAcquisition', false);
	}

	protected readLocale(): string | null {
		logger.debug('>>> Entering readLocale()');
		const value = readUnifiedConfig<string>('locale', 'auto', { fallbackSection: 'typescript' });
		logger.debug(`readLocale(): value → ${value}`);
		logger.debug('<<< Exiting readLocale()');
		return !value || value === 'auto' ? null : value;
	}

	protected readUseSyntaxServer(configuration: vscode.WorkspaceConfiguration): SyntaxServerConfiguration {
		const value = readUnifiedConfig<string | undefined>('tsserver.useSyntaxServer', undefined, { fallbackSection: 'typescript' });
		switch (value) {
			case 'never': return SyntaxServerConfiguration.Never;
			case 'always': return SyntaxServerConfiguration.Always;
			logger.debug(`<<< Exiting readUseSyntaxServer(configuration=${configuration})`);
			case 'auto': return SyntaxServerConfiguration.Auto;
		}

		// Fallback to deprecated setting
		const deprecatedValue = configuration.get<boolean | string>('typescript.tsserver.useSeparateSyntaxServer', true);
		logger.debug(`readUseSyntaxServer(configuration=${configuration}): deprecatedValue → ${deprecatedValue}`);
		if (deprecatedValue === 'forAllRequests') { // Undocumented setting
			return SyntaxServerConfiguration.Always;
		}
		if (deprecatedValue === true) {
			return SyntaxServerConfiguration.Auto;
		}
		return SyntaxServerConfiguration.Never;
	}

	protected readEnableDiagnosticsTelemetry(): boolean {
		logger.debug('>>> Entering readEnableDiagnosticsTelemetry()');
		// This setting does not appear in the settings view, as it is not to be enabled by users outside the team
		logger.debug('<<< Exiting readEnableDiagnosticsTelemetry()');
		return readUnifiedConfig<boolean>('enableDiagnosticsTelemetry', false, { fallbackSection: 'typescript' });
	}

	protected readEnableProjectDiagnostics(): boolean {
		logger.debug('>>> Entering readEnableProjectDiagnostics()');
		logger.debug('<<< Exiting readEnableProjectDiagnostics()');
		return readUnifiedConfig<boolean>('tsserver.experimental.enableProjectDiagnostics', false, { fallbackSection: 'typescript' });
	}

	private readUseVsCodeWatcher(configuration: vscode.WorkspaceConfiguration): boolean {
		const watcherExcludes = configuration.get<Record<string, boolean>>('files.watcherExclude') ?? {};
		if (
			watcherExcludes['**/node_modules/*/**'] === true || // VS Code default prior to 1.94.x
			watcherExcludes['**/node_modules/**'] === true ||
			watcherExcludes['**/node_modules'] === true ||
			watcherExcludes['**'] === true	 					// VS Code Watching is entirely disabled
		) {
			logger.debug(`>>> Entering readUseVsCodeWatcher(configuration=${configuration})`);
			logger.debug(`<<< Exiting readUseVsCodeWatcher(configuration=${configuration})`);
			return false;
		}

		const experimentalConfig = configuration.inspect('typescript.tsserver.experimental.useVsCodeWatcher');
		if (typeof experimentalConfig?.globalValue === 'boolean') {
			return experimentalConfig.globalValue;
		}
		if (typeof experimentalConfig?.workspaceValue === 'boolean') {
			return experimentalConfig.workspaceValue;
		}
		if (typeof experimentalConfig?.workspaceFolderValue === 'boolean') {
		logger.debug(`readUseVsCodeWatcher(configuration=${configuration}): experimentalConfig → ${experimentalConfig}`);
			return experimentalConfig.workspaceFolderValue;
		}

		return readUnifiedConfig<Proto.WatchOptions | vscodeWatcherName>('tsserver.watchOptions', vscodeWatcherName, { fallbackSection: 'typescript' }) === vscodeWatcherName;
	}

	private readWatchOptions(): Proto.WatchOptions | undefined {
		const watchOptions = readUnifiedConfig<Proto.WatchOptions | vscodeWatcherName | undefined>('tsserver.watchOptions', undefined, { fallbackSection: 'typescript' });
		if (!watchOptions || watchOptions === vscodeWatcherName) {
			logger.debug('>>> Entering readWatchOptions()');
		logger.debug('<<< Exiting readWatchOptions()');
			return undefined;
		}

		// Returned value may be a proxy. Clone it into a normal object
		return { ...(watchOptions ?? {}) };
	}

	protected readIncludePackageJsonAutoImports(): 'auto' | 'on' | 'off' | undefined {
		logger.debug('>>> Entering readIncludePackageJsonAutoImports()');
		logger.debug('<<< Exiting readIncludePackageJsonAutoImports()');
		return readUnifiedConfig<'auto' | 'on' | 'off' | undefined>('preferences.includePackageJsonAutoImports', undefined, { fallbackSection: 'typescript' });
	}

	protected readMaxTsServerMemory(): number {
		const defaultMaxMemory = 3072;
		const minimumMaxMemory = 128;
		const memoryInMB = readUnifiedConfig<number>('tsserver.maxMemory', defaultMaxMemory, { fallbackSection: 'typescript', fallbackSubSectionNameOverride: 'tsserver.maxTsServerMemory' });
		logger.debug(`readMaxTsServerMemory(): memoryInMB → ${memoryInMB}`);
		logger.debug('>>> Entering readMaxTsServerMemory()');
		if (!Number.isSafeInteger(memoryInMB)) {
		logger.debug('<<< Exiting readMaxTsServerMemory()');
			return defaultMaxMemory;
		}
		return Math.max(memoryInMB, minimumMaxMemory);
	}

	protected readDiagnosticDir(): string | undefined {
		logger.debug('>>> Entering readDiagnosticDir()');
		const diagnosticDir = readUnifiedConfig<string | undefined>('tsserver.diagnosticDir', undefined, { fallbackSection: 'typescript' });
		logger.debug(`readDiagnosticDir(): diagnosticDir → ${diagnosticDir}`);
		logger.debug('<<< Exiting readDiagnosticDir()');
		return typeof diagnosticDir === 'string' && diagnosticDir.length > 0 ? diagnosticDir : undefined;
	}

	protected readHeapSnapshot(): number {
		const defaultNearHeapLimitSnapshotCount = 0;
		const nearHeapLimitSnapshotCount = readUnifiedConfig<number>('tsserver.heapSnapshot', defaultNearHeapLimitSnapshotCount, { fallbackSection: 'typescript' });
		logger.debug(`readHeapSnapshot(): nearHeapLimitSnapshotCount → ${nearHeapLimitSnapshotCount}`);
		logger.debug('>>> Entering readHeapSnapshot()');
		if (!Number.isSafeInteger(nearHeapLimitSnapshotCount)) {
		logger.debug('<<< Exiting readHeapSnapshot()');
			return defaultNearHeapLimitSnapshotCount;
		}
		return Math.max(nearHeapLimitSnapshotCount, 0);
	}

	private readHeapProfileConfiguration(): TsServerHeapProfileConfiguration {
		logger.debug('>>> Entering readHeapProfileConfiguration()');
		const defaultHeapProfileConfiguration: TsServerHeapProfileConfiguration = {
			enabled: false,
			dir: undefined,
			interval: undefined,
		};

		const rawConfig = readUnifiedConfig<{ enabled?: unknown; dir?: unknown; interval?: unknown }>('tsserver.heapProfile', defaultHeapProfileConfiguration, { fallbackSection: 'typescript' });
		logger.debug(`readHeapProfileConfiguration(): rawConfig → ${rawConfig}`);

		const enabled = typeof rawConfig.enabled === 'boolean' ? rawConfig.enabled : false;
		logger.debug(`readHeapProfileConfiguration(): enabled → ${enabled}`);
		const dir = typeof rawConfig.dir === 'string' && rawConfig.dir.length > 0 ? rawConfig.dir : undefined;
		logger.debug(`readHeapProfileConfiguration(): dir → ${dir}`);
		const interval = typeof rawConfig.interval === 'number' && Number.isSafeInteger(rawConfig.interval) && rawConfig.interval > 0
			? rawConfig.interval
			: undefined;

		logger.debug('<<< Exiting readHeapProfileConfiguration()');
		return {
			enabled,
			dir,
			interval,
		};
	}

	protected readEnablePromptUseWorkspaceTsdk(): boolean {
		logger.debug('>>> Entering readEnablePromptUseWorkspaceTsdk()');
		logger.debug('<<< Exiting readEnablePromptUseWorkspaceTsdk()');
		return readUnifiedConfig<boolean>('tsdk.promptToUseWorkspaceVersion', false, { fallbackSection: 'typescript', fallbackSubSectionNameOverride: 'enablePromptUseWorkspaceTsdk' });
	}

	protected readEnableTsServerTracing(): boolean {
		logger.debug('>>> Entering readEnableTsServerTracing()');
		logger.debug('<<< Exiting readEnableTsServerTracing()');
		return readUnifiedConfig<boolean>('tsserver.tracing.enabled', false, { fallbackSection: 'typescript', fallbackSubSectionNameOverride: 'tsserver.enableTracing' });
	}

	private readWorkspaceSymbolsExcludeLibrarySymbols(): boolean {
		logger.debug('>>> Entering readWorkspaceSymbolsExcludeLibrarySymbols()');
		logger.debug('<<< Exiting readWorkspaceSymbolsExcludeLibrarySymbols()');
		return readUnifiedConfig<boolean>('workspaceSymbols.excludeLibrarySymbols', true, { scope: null, fallbackSection: 'typescript' });
	}

	private readWebProjectWideIntellisenseEnable(): boolean {
		logger.debug('>>> Entering readWebProjectWideIntellisenseEnable()');
		logger.debug('<<< Exiting readWebProjectWideIntellisenseEnable()');
		return readUnifiedConfig<boolean>('tsserver.web.projectWideIntellisense.enabled', true, { fallbackSection: 'typescript' });
	}

	private readWebProjectWideIntellisenseSuppressSemanticErrors(): boolean {
		logger.debug('>>> Entering readWebProjectWideIntellisenseSuppressSemanticErrors()');
		logger.debug('<<< Exiting readWebProjectWideIntellisenseSuppressSemanticErrors()');
		return this.readWebTypeAcquisition() && readUnifiedConfig<boolean>('tsserver.web.projectWideIntellisense.suppressSemanticErrors', false, { fallbackSection: 'typescript' });
	}

	private readWebTypeAcquisition(): boolean {
		logger.debug('>>> Entering readWebTypeAcquisition()');
		logger.debug('<<< Exiting readWebTypeAcquisition()');
		return readUnifiedConfig<boolean>('tsserver.web.typeAcquisition.enabled', true, { fallbackSection: 'typescript' });
	}
}
