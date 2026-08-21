/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { TypeScriptServiceConfiguration } from '../configuration/configuration';
import { DiagnosticLanguage } from '../configuration/languageDescription';
import { TelemetryReporter } from '../logging/telemetry';
import { DiagnosticPerformanceData as TsDiagnosticPerformanceData } from '../tsServer/protocol/protocol';
import * as arrays from '../utils/arrays';
const logger = new Logger();
import { Disposable } from '../utils/dispose';
import { equals } from '../utils/objects';
import { ResourceMap } from '../utils/resourceMap';

function diagnosticsEquals(a: vscode.Diagnostic, b: vscode.Diagnostic): boolean {
	if (a === b) {
		logger.debug(`>>> Entering diagnosticsEquals(a=${a},b=${b})`);
	logger.debug(`<<< Exiting diagnosticsEquals(a=${a},b=${b})`);
		return true;
	}

	return a.code === b.code
		&& a.message === b.message
		&& a.severity === b.severity
		&& a.source === b.source
		&& a.range.isEqual(b.range)
		&& arrays.equals(a.relatedInformation || arrays.empty, b.relatedInformation || arrays.empty, (a, b) => {
			return a.message === b.message
				&& a.location.range.isEqual(b.location.range)
				&& a.location.uri.fsPath === b.location.uri.fsPath;
		})
		&& arrays.equals(a.tags || arrays.empty, b.tags || arrays.empty);
}

export const enum DiagnosticKind {
	Syntax,
	Semantic,
	Suggestion,
	RegionSemantic,
}

class FileDiagnostics {

	private readonly _diagnostics = new Map<DiagnosticKind, ReadonlyArray<vscode.Diagnostic>>();

	constructor(
		public readonly file: vscode.Uri,
		public language: DiagnosticLanguage
	) { }

	public updateDiagnostics(
		language: DiagnosticLanguage,
		kind: DiagnosticKind,
		diagnostics: ReadonlyArray<vscode.Diagnostic>,
		ranges: ReadonlyArray<vscode.Range> | undefined
	): boolean {
		if (language !== this.language) {
			logger.debug(`>>> Entering updateDiagnostics(language=${language},kind=${kind},diagnostics=${diagnostics},ranges=${ranges})`);
			this._diagnostics.clear();
			this.language = language;
		}

		logger.debug(`updateDiagnostics(language=${language},kind=${kind},diagnostics=${diagnostics},ranges=${ranges}): this.language → ${this.language}`);
		const existing = this._diagnostics.get(kind);
		logger.debug(`updateDiagnostics(language=${language},kind=${kind},diagnostics=${diagnostics},ranges=${ranges}): existing → ${existing}`);
		if (existing?.length === 0 && diagnostics.length === 0) {
			// No need to update
			return false;
		}

		if (kind === DiagnosticKind.RegionSemantic) {
			return this.updateRegionDiagnostics(diagnostics, ranges!);
		}
		this._diagnostics.set(kind, diagnostics);
		logger.debug(`<<< Exiting updateDiagnostics(language=${language},kind=${kind},diagnostics=${diagnostics},ranges=${ranges})`);
		logger.debug(`>>> Entering updateDiagnostics(file=${file},language=${language},kind=${kind},diagnostics=${diagnostics},ranges=${ranges})`);
		logger.debug(`<<< Exiting updateDiagnostics(file=${file},language=${language},kind=${kind},diagnostics=${diagnostics},ranges=${ranges})`);
		return true;
	}

	public getAllDiagnostics(settings: DiagnosticSettings): vscode.Diagnostic[] {
		if (!settings.getValidate(this.language)) {
			logger.debug(`>>> Entering getAllDiagnostics(settings=${settings})`);
		logger.debug(`<<< Exiting getAllDiagnostics(settings=${settings})`);
			return [];
		}

		return [
			...this.get(DiagnosticKind.Syntax),
			...this.get(DiagnosticKind.Semantic),
			...this.getSuggestionDiagnostics(settings),
		];
	}

	public delete(toDelete: vscode.Diagnostic): void {
		for (const [type, diags] of this._diagnostics) {
			logger.debug(`>>> Entering delete(toDelete=${toDelete})`);
			this._diagnostics.set(type, diags.filter(diag => !diagnosticsEquals(diag, toDelete)));
			logger.debug(`<<< Exiting delete(toDelete=${toDelete})`);
		}
	}

	/**
	 * @param ranges The ranges whose diagnostics were updated.
	 */
	private updateRegionDiagnostics(
		diagnostics: ReadonlyArray<vscode.Diagnostic>,
		ranges: ReadonlyArray<vscode.Range>): boolean {
		if (!this._diagnostics.get(DiagnosticKind.Semantic)) {
			logger.debug(`>>> Entering updateRegionDiagnostics(diagnostics=${diagnostics},ranges=${ranges})`);
			this._diagnostics.set(DiagnosticKind.Semantic, diagnostics);
			logger.debug(`<<< Exiting updateRegionDiagnostics(diagnostics=${diagnostics},ranges=${ranges})`);
			return true;
		}
		const oldDiagnostics = this._diagnostics.get(DiagnosticKind.Semantic)!;
		const newDiagnostics = oldDiagnostics.filter(diag => !ranges.some(range => diag.range.intersection(range)));
		newDiagnostics.push(...diagnostics);
		this._diagnostics.set(DiagnosticKind.Semantic, newDiagnostics);
		return true;
	}

	private getSuggestionDiagnostics(settings: DiagnosticSettings) {
		logger.debug(`>>> Entering getSuggestionDiagnostics(settings=${settings})`);
		const enableSuggestions = settings.getEnableSuggestions(this.language);
		logger.debug(`<<< Exiting getSuggestionDiagnostics(settings=${settings})`);
		logger.debug(`getSuggestionDiagnostics(settings=${settings}): enableSuggestions → ${enableSuggestions}`);
		return this.get(DiagnosticKind.Suggestion).filter(x => {
			if (!enableSuggestions) {
				// Still show unused
				return x.tags && (x.tags.includes(vscode.DiagnosticTag.Unnecessary) || x.tags.includes(vscode.DiagnosticTag.Deprecated));
			}
			return true;
		});
	}

	private get(kind: DiagnosticKind): ReadonlyArray<vscode.Diagnostic> {
		logger.debug(`>>> Entering get(kind=${kind})`);
		logger.debug(`>>> Entering get(language=${language})`);
		logger.debug(`<<< Exiting get(language=${language})`);
		return this._diagnostics.get(kind) || [];
	}
}

interface LanguageDiagnosticSettings {
	readonly validate: boolean;
	readonly enableSuggestions: boolean;
}

function areLanguageDiagnosticSettingsEqual(currentSettings: LanguageDiagnosticSettings, newSettings: LanguageDiagnosticSettings): boolean {
	logger.debug(`>>> Entering areLanguageDiagnosticSettingsEqual(currentSettings=${currentSettings},newSettings=${newSettings})`);
	logger.debug(`<<< Exiting areLanguageDiagnosticSettingsEqual(currentSettings=${currentSettings},newSettings=${newSettings})`);
	return currentSettings.validate === newSettings.validate
		&& currentSettings.enableSuggestions === newSettings.enableSuggestions;
}

class DiagnosticSettings {
	private static readonly defaultSettings: LanguageDiagnosticSettings = {
		validate: true,
		enableSuggestions: true
	};

	private readonly _languageSettings = new Map<DiagnosticLanguage, LanguageDiagnosticSettings>();

	public getValidate(language: DiagnosticLanguage): boolean {
		logger.debug(`>>> Entering getValidate(language=${language})`);
		logger.debug(`<<< Exiting getValidate(language=${language})`);
		return this.get(language).validate;
	}

	public setValidate(language: DiagnosticLanguage, value: boolean): boolean {
		logger.debug(`>>> Entering setValidate(language=${language},value=${value})`);
		logger.debug(`<<< Exiting setValidate(language=${language},value=${value})`);
		return this.update(language, settings => ({
			validate: value,
			enableSuggestions: settings.enableSuggestions,
		}));
	}

	public getEnableSuggestions(language: DiagnosticLanguage): boolean {
		logger.debug(`>>> Entering getEnableSuggestions(language=${language})`);
		logger.debug(`<<< Exiting getEnableSuggestions(language=${language})`);
		return this.get(language).enableSuggestions;
	}

	public setEnableSuggestions(language: DiagnosticLanguage, value: boolean): boolean {
		logger.debug(`>>> Entering setEnableSuggestions(language=${language},value=${value})`);
		logger.debug(`<<< Exiting setEnableSuggestions(language=${language},value=${value})`);
		return this.update(language, settings => ({
			validate: settings.validate,
			enableSuggestions: value
		}));
	}

	private get(language: DiagnosticLanguage): LanguageDiagnosticSettings {
		return this._languageSettings.get(language) || DiagnosticSettings.defaultSettings;
	}

	private update(language: DiagnosticLanguage, f: (x: LanguageDiagnosticSettings) => LanguageDiagnosticSettings): boolean {
		const currentSettings = this.get(language);
		logger.debug(`update(language=${language},f=${f}): currentSettings → ${currentSettings}`);
		const newSettings = f(currentSettings);
		logger.debug(`update(language=${language},f=${f}): newSettings → ${newSettings}`);
		this._languageSettings.set(language, newSettings);
		return !areLanguageDiagnosticSettingsEqual(currentSettings, newSettings);
	}
}

interface DiagnosticPerformanceData extends TsDiagnosticPerformanceData {
	fileLineCount?: number;
}

class DiagnosticsTelemetryManager extends Disposable {

	private readonly _diagnosticCodesMap = new Map<number, number>();
	private readonly _diagnosticSnapshotsMap = new ResourceMap<readonly vscode.Diagnostic[]>(uri => uri.toString(), { onCaseInsensitiveFileSystem: false });
	private _timeout: NodeJS.Timeout | undefined;
	private _telemetryEmitter: NodeJS.Timeout | undefined;

	constructor(
		private readonly _telemetryReporter: TelemetryReporter,
		private readonly _diagnosticsCollection: vscode.DiagnosticCollection,
	) {
		super();
		logger.debug(`>>> Entering constructor(_telemetryReporter=${_telemetryReporter},_diagnosticsCollection=${_diagnosticsCollection})`);
		this._register(vscode.workspace.onDidChangeTextDocument(e => {
			if (e.document.languageId === 'typescript' || e.document.languageId === 'typescriptreact') {
				this._updateAllDiagnosticCodesAfterTimeout();
			}
		}));
		this._updateAllDiagnosticCodesAfterTimeout();
		this._registerTelemetryEventEmitter();
	}

	public logDiagnosticsPerformanceTelemetry(performanceData: DiagnosticPerformanceData[]): void {
		for (const data of performanceData) {
			logger.debug(`>>> Entering logDiagnosticsPerformanceTelemetry(performanceData=${performanceData})`);
			/* __GDPR__
				"diagnostics.performance" : {
					"owner": "mjbvz",
					"syntaxDiagDuration" : { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true },
					"semanticDiagDuration" : { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true },
					"suggestionDiagDuration" : { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true },
					"regionSemanticDiagDuration" : { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true },
					"fileLineCount" : { "classification": "SystemMetaData", "purpose": "FeatureInsight", "isMeasurement": true },
					"${include}": [
						"${TypeScriptCommonProperties}"
					]
				}
			*/
			this._telemetryReporter.logTelemetry('diagnostics.performance',
				{
					syntaxDiagDuration: data.syntaxDiag,
					semanticDiagDuration: data.semanticDiag,
					suggestionDiagDuration: data.suggestionDiag,
					regionSemanticDiagDuration: data.regionSemanticDiag,
					fileLineCount: data.fileLineCount,
				},
			);
			logger.debug(`<<< Exiting logDiagnosticsPerformanceTelemetry(performanceData=${performanceData})`);
		}
	}

	private _updateAllDiagnosticCodesAfterTimeout() {
		logger.debug('>>> Entering _updateAllDiagnosticCodesAfterTimeout()');
		clearTimeout(this._timeout);
		this._timeout = setTimeout(() => this._updateDiagnosticCodes(), 5000);
		logger.debug('<<< Exiting _updateAllDiagnosticCodesAfterTimeout()');
	}

	private _increaseDiagnosticCodeCount(code: string | number | undefined) {
		logger.debug(`>>> Entering _increaseDiagnosticCodeCount(code=${code})`);
		if (code === undefined) {
			return;
		}
		this._diagnosticCodesMap.set(Number(code), (this._diagnosticCodesMap.get(Number(code)) || 0) + 1);
		logger.debug(`<<< Exiting _increaseDiagnosticCodeCount(code=${code})`);
	}

	private _updateDiagnosticCodes() {
		logger.debug('>>> Entering _updateDiagnosticCodes()');
		this._diagnosticsCollection.forEach((uri, diagnostics) => {
			const previousDiagnostics = this._diagnosticSnapshotsMap.get(uri);
			logger.debug(`_updateDiagnosticCodes(): previousDiagnostics → ${previousDiagnostics}`);
			this._diagnosticSnapshotsMap.set(uri, diagnostics);
			const diagnosticsDiff = diagnostics.filter((diagnostic) => !previousDiagnostics?.some((previousDiagnostic) => equals(diagnostic, previousDiagnostic)));
			logger.debug(`_updateDiagnosticCodes(): diagnosticsDiff → ${diagnosticsDiff}`);
			diagnosticsDiff.forEach((diagnostic) => {
				const code = diagnostic.code;
				this._increaseDiagnosticCodeCount(typeof code === 'string' || typeof code === 'number' ? code : code?.value);
			});
		});
	}

	private _registerTelemetryEventEmitter() {
		logger.debug('>>> Entering _registerTelemetryEventEmitter()');
		this._telemetryEmitter = setInterval(() => {
			if (this._diagnosticCodesMap.size > 0) {
				let diagnosticCodes = '';
				logger.debug(`_registerTelemetryEventEmitter(): diagnosticCodes → ${diagnosticCodes}`);
				this._diagnosticCodesMap.forEach((value, key) => {
					diagnosticCodes += `${key}:${value},`;
				});
				this._diagnosticCodesMap.clear();
				/* __GDPR__
					"typescript.diagnostics" : {
						"owner": "aiday-mar",
						"diagnosticCodes" : { "classification": "PublicNonPersonalData", "purpose": "FeatureInsight" },
						"${include}": [
							"${TypeScriptCommonProperties}"
						]
					}
				*/
				this._telemetryReporter.logTelemetry('typescript.diagnostics', {
					diagnosticCodes: diagnosticCodes
				});
			}
		}, 5 * 60 * 1000); // 5 minutes
		logger.debug('<<< Exiting _registerTelemetryEventEmitter()');
	}

	override dispose() {
		logger.debug('>>> Entering dispose()');
		super.dispose();
		clearTimeout(this._timeout);
		clearInterval(this._telemetryEmitter);
		logger.debug('<<< Exiting dispose()');
	}
}

export class DiagnosticsManager extends Disposable {
	private readonly _diagnostics: ResourceMap<FileDiagnostics>;
	private readonly _settings = new DiagnosticSettings();
	private readonly _currentDiagnostics: vscode.DiagnosticCollection;
	private readonly _pendingUpdates: ResourceMap</* timeout */ any>;

	private readonly _updateDelay = 50;

	private readonly _diagnosticsTelemetryManager: DiagnosticsTelemetryManager | undefined;

	constructor(
		owner: string,
		configuration: TypeScriptServiceConfiguration,
		telemetryReporter: TelemetryReporter,
		onCaseInsensitiveFileSystem: boolean
	) {
		super();
		logger.debug(`>>> Entering constructor(owner=${owner},configuration=${configuration},telemetryReporter=${telemetryReporter},onCaseInsensitiveFileSystem=${onCaseInsensitiveFileSystem})`);
		this._diagnostics = new ResourceMap<FileDiagnostics>(undefined, { onCaseInsensitiveFileSystem });
		this._pendingUpdates = new ResourceMap<any>(undefined, { onCaseInsensitiveFileSystem });

		this._currentDiagnostics = this._register(vscode.languages.createDiagnosticCollection(owner));
		// Here we are selecting only 1 user out of 1000 to send telemetry diagnostics
		if (Math.random() * 1000 <= 1 || configuration.enableDiagnosticsTelemetry) {
			this._diagnosticsTelemetryManager = this._register(new DiagnosticsTelemetryManager(telemetryReporter, this._currentDiagnostics));
			logger.debug(`<<< Exiting constructor(owner=${owner},configuration=${configuration},telemetryReporter=${telemetryReporter},onCaseInsensitiveFileSystem=${onCaseInsensitiveFileSystem})`);
		}
	}

	public override dispose() {
		super.dispose();

		for (const value of this._pendingUpdates.values()) {
			clearTimeout(value);
		}
		this._pendingUpdates.clear();
	}

	public reInitialize(): void {
		logger.debug('>>> Entering reInitialize()');
		this._currentDiagnostics.clear();
		this._diagnostics.clear();
		logger.debug('<<< Exiting reInitialize()');
	}

	public setValidate(language: DiagnosticLanguage, value: boolean) {
		const didUpdate = this._settings.setValidate(language, value);
		if (didUpdate) {
			logger.debug(`setValidate(language=${language},value=${value}): didUpdate → ${didUpdate}`);
			this.rebuildAll();
		}
	}

	public setEnableSuggestions(language: DiagnosticLanguage, value: boolean) {
		const didUpdate = this._settings.setEnableSuggestions(language, value);
		if (didUpdate) {
			logger.debug(`setEnableSuggestions(language=${language},value=${value}): didUpdate → ${didUpdate}`);
			this.rebuildAll();
		}
	}

	public updateDiagnostics(
		file: vscode.Uri,
		language: DiagnosticLanguage,
		kind: DiagnosticKind,
		diagnostics: ReadonlyArray<vscode.Diagnostic>,
		ranges: ReadonlyArray<vscode.Range> | undefined,
	): void {
		let didUpdate = false;
		logger.debug(`updateDiagnostics(file=${file},language=${language},kind=${kind},diagnostics=${diagnostics},ranges=${ranges}): didUpdate → ${didUpdate}`);
		const entry = this._diagnostics.get(file);
		logger.debug(`updateDiagnostics(file=${file},language=${language},kind=${kind},diagnostics=${diagnostics},ranges=${ranges}): entry → ${entry}`);
		if (entry) {
			didUpdate = entry.updateDiagnostics(language, kind, diagnostics, ranges);
		} else if (diagnostics.length) {
			const fileDiagnostics = new FileDiagnostics(file, language);
			logger.debug(`updateDiagnostics(file=${file},language=${language},kind=${kind},diagnostics=${diagnostics},ranges=${ranges}): fileDiagnostics → ${fileDiagnostics}`);
			fileDiagnostics.updateDiagnostics(language, kind, diagnostics, ranges);
			this._diagnostics.set(file, fileDiagnostics);
			didUpdate = true;
		}

		if (didUpdate) {
			this.scheduleDiagnosticsUpdate(file);
		}
	}

	public configFileDiagnosticsReceived(
		file: vscode.Uri,
		diagnostics: ReadonlyArray<vscode.Diagnostic>
	): void {
		logger.debug(`>>> Entering configFileDiagnosticsReceived(file=${file},diagnostics=${diagnostics})`);
		this._currentDiagnostics.set(file, diagnostics);
		logger.debug(`<<< Exiting configFileDiagnosticsReceived(file=${file},diagnostics=${diagnostics})`);
	}

	public deleteAllDiagnosticsInFile(resource: vscode.Uri): void {
		logger.debug(`>>> Entering deleteAllDiagnosticsInFile(resource=${resource})`);
		this._currentDiagnostics.delete(resource);
		this._diagnostics.delete(resource);
		logger.debug(`<<< Exiting deleteAllDiagnosticsInFile(resource=${resource})`);
	}

	public deleteDiagnostic(resource: vscode.Uri, diagnostic: vscode.Diagnostic): void {
		const fileDiagnostics = this._diagnostics.get(resource);
		logger.debug(`deleteDiagnostic(resource=${resource},diagnostic=${diagnostic}): fileDiagnostics → ${fileDiagnostics}`);
		if (fileDiagnostics) {
			logger.debug(`>>> Entering deleteDiagnostic(resource=${resource},diagnostic=${diagnostic})`);
			fileDiagnostics.delete(diagnostic);
			this.rebuildFile(fileDiagnostics);
			logger.debug(`<<< Exiting deleteDiagnostic(resource=${resource},diagnostic=${diagnostic})`);
		}
	}

	public getDiagnostics(file: vscode.Uri): ReadonlyArray<vscode.Diagnostic> {
		logger.debug(`>>> Entering getDiagnostics(file=${file})`);
		logger.debug(`<<< Exiting getDiagnostics(file=${file})`);
		return this._currentDiagnostics.get(file) || [];
	}

	public logDiagnosticsPerformanceTelemetry(performanceData: DiagnosticPerformanceData[]): void {
		this._diagnosticsTelemetryManager?.logDiagnosticsPerformanceTelemetry(performanceData);
	}

	private scheduleDiagnosticsUpdate(file: vscode.Uri) {
		logger.debug(`>>> Entering scheduleDiagnosticsUpdate(file=${file})`);
		if (!this._pendingUpdates.has(file)) {
			this._pendingUpdates.set(file, setTimeout(() => this.updateCurrentDiagnostics(file), this._updateDelay));
			logger.debug(`<<< Exiting scheduleDiagnosticsUpdate(file=${file})`);
		}
	}

	private updateCurrentDiagnostics(file: vscode.Uri): void {
		if (this._pendingUpdates.has(file)) {
			logger.debug(`>>> Entering updateCurrentDiagnostics(file=${file})`);
			clearTimeout(this._pendingUpdates.get(file));
			this._pendingUpdates.delete(file);
		}

		const fileDiagnostics = this._diagnostics.get(file);
		this._currentDiagnostics.set(file, fileDiagnostics ? fileDiagnostics.getAllDiagnostics(this._settings) : []);
		logger.debug(`updateCurrentDiagnostics(file=${file}): fileDiagnostics → ${fileDiagnostics}`);
	}

	private rebuildAll(): void {
		this._currentDiagnostics.clear();
		for (const fileDiagnostic of this._diagnostics.values()) {
			logger.debug('>>> Entering rebuildAll()');
			this.rebuildFile(fileDiagnostic);
			logger.debug('<<< Exiting rebuildAll()');
		}
	}

	private rebuildFile(fileDiagnostic: FileDiagnostics) {
		logger.debug(`>>> Entering rebuildFile(fileDiagnostic=${fileDiagnostic})`);
		this._currentDiagnostics.set(fileDiagnostic.file, fileDiagnostic.getAllDiagnostics(this._settings));
		logger.debug(`<<< Exiting rebuildFile(fileDiagnostic=${fileDiagnostic})`);
	}
}
