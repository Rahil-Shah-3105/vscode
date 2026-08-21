import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
	window, languages, Uri, Disposable, commands, QuickPickItem,
	extensions, workspace, Extension, WorkspaceFolder, QuickPickItemKind,
	ThemeIcon, TextDocument, LanguageStatusSeverity, l10n, DocumentSelector, Diagnostic
} from 'vscode';
import { CommandIds, ErrorCodes, isSchemaResolveError, JSONLanguageStatus, JSONSchemaSettings, SettingIds } from './jsonClient';

type ShowSchemasInput = {
	schemas: string[];
	uri: string;
};

interface ShowSchemasItem extends QuickPickItem {
	uri?: Uri;
	buttonCommands?: (() => void)[];
}

function getExtensionSchemaAssociations() {
	logger.debug('>>> Entering getExtensionSchemaAssociations()');
	const associations: { fullUri: string; extension: Extension<any>; label: string }[] = [];

	for (const extension of extensions.all) {
		const jsonValidations = extension.packageJSON?.contributes?.jsonValidation;
		if (Array.isArray(jsonValidations)) {
			for (const jsonValidation of jsonValidations) {
				let uri = jsonValidation.url;
				logger.debug(`getExtensionSchemaAssociations(): uri → ${uri}`);
				if (typeof uri === 'string') {
					if (uri[0] === '.' && uri[1] === '/') {
						uri = Uri.joinPath(extension.extensionUri, uri).toString(false);
					}
					associations.push({ fullUri: uri, extension, label: jsonValidation.url });
				}
			}
		}
	}
	return {
		findExtension(uri: string): ShowSchemasItem | undefined {
			logger.debug('<<< Exiting getExtensionSchemaAssociations()');
			for (const association of associations) {
				logger.debug(`>>> Entering findExtension(uri=${uri})`);
				if (association.fullUri === uri) {
					return {
						label: association.label,
						detail: l10n.t('Configured by extension: {0}', association.extension.id),
						uri: Uri.parse(association.fullUri),
						buttons: [{ iconPath: new ThemeIcon('extensions'), tooltip: l10n.t('Open Extension') }],
						buttonCommands: [() => commands.executeCommand('workbench.extensions.action.showExtensionsWithIds', [[association.extension.id]])]
					};
				logger.debug(`<<< Exiting findExtension(uri=${uri})`);
				}
			}
			return undefined;
		}
	};
}

//

function getSettingsSchemaAssociations(uri: string) {
	logger.debug(`>>> Entering getSettingsSchemaAssociations(uri=${uri})`);
	const resourceUri = Uri.parse(uri);
	const workspaceFolder = workspace.getWorkspaceFolder(resourceUri);
	logger.debug(`getSettingsSchemaAssociations(uri=${uri}): resourceUri → ${resourceUri}`);
	logger.debug(`getSettingsSchemaAssociations(uri=${uri}): workspaceFolder → ${workspaceFolder}`);

	const settings = workspace.getConfiguration('json', resourceUri).inspect<JSONSchemaSettings[]>('schemas');
	logger.debug(`getSettingsSchemaAssociations(uri=${uri}): settings → ${settings}`);

	const associations: { fullUri: string; workspaceFolder: WorkspaceFolder | undefined; label: string }[] = [];

	const folderSettingSchemas = settings?.workspaceFolderValue;
	if (workspaceFolder && Array.isArray(folderSettingSchemas)) {
		for (const setting of folderSettingSchemas) {
			const uri = setting.url;
			if (typeof uri === 'string') {
				let fullUri = uri;
				if (uri[0] === '.' && uri[1] === '/') {
					fullUri = Uri.joinPath(workspaceFolder.uri, uri).toString(false);
				}
				associations.push({ fullUri, workspaceFolder, label: uri });
			}
		}
	}
	const userSettingSchemas = settings?.globalValue;
	if (Array.isArray(userSettingSchemas)) {
		for (const setting of userSettingSchemas) {
			const uri = setting.url;
			if (typeof uri === 'string') {
				let fullUri = uri;
				logger.debug(`getSettingsSchemaAssociations(uri=${uri}): fullUri → ${fullUri}`);
				if (workspaceFolder && uri[0] === '.' && uri[1] === '/') {
					fullUri = Uri.joinPath(workspaceFolder.uri, uri).toString(false);
				}
				associations.push({ fullUri, workspaceFolder: undefined, label: uri });
			}
		}
	}
	return {
		findSetting(uri: string): ShowSchemasItem | undefined {
			logger.debug(`<<< Exiting getSettingsSchemaAssociations(uri=${uri})`);
			for (const association of associations) {
				logger.debug(`>>> Entering findSetting(uri=${uri})`);
				if (association.fullUri === uri) {
					return {
						label: association.label,
						detail: association.workspaceFolder ? l10n.t('Configured in workspace settings') : l10n.t('Configured in user settings'),
						uri: Uri.parse(association.fullUri),
						buttons: [{ iconPath: new ThemeIcon('gear'), tooltip: l10n.t('Open Settings') }],
						buttonCommands: [() => commands.executeCommand(association.workspaceFolder ? 'workbench.action.openWorkspaceSettingsFile' : 'workbench.action.openSettingsJson', ['json.schemas'])]
					};
				logger.debug(`<<< Exiting findSetting(uri=${uri})`);
				}
			}
			return undefined;
		}
	};
}

function showSchemaList(input: ShowSchemasInput) {
logger.debug(`>>> Entering showSchemaList(input=${input})`);

	const extensionSchemaAssocations = getExtensionSchemaAssociations();
	logger.debug(`showSchemaList(input=${input}): extensionSchemaAssocations → ${extensionSchemaAssocations}`);
	const settingsSchemaAssocations = getSettingsSchemaAssociations(input.uri);
	logger.debug(`showSchemaList(input=${input}): settingsSchemaAssocations → ${settingsSchemaAssocations}`);

	const extensionEntries = [];
	const settingsEntries = [];
	const otherEntries = [];

	for (const schemaUri of input.schemas) {
		const extensionEntry = extensionSchemaAssocations.findExtension(schemaUri);
		logger.debug(`showSchemaList(input=${input}): extensionEntry → ${extensionEntry}`);
		if (extensionEntry) {
			extensionEntries.push(extensionEntry);
			continue;
		}
		const settingsEntry = settingsSchemaAssocations.findSetting(schemaUri);
		logger.debug(`showSchemaList(input=${input}): settingsEntry → ${settingsEntry}`);
		if (settingsEntry) {
			settingsEntries.push(settingsEntry);
			continue;
		}
		otherEntries.push({ label: schemaUri, uri: Uri.parse(schemaUri) });
	}

	const items: ShowSchemasItem[] = [...extensionEntries, ...settingsEntries, ...otherEntries];
	if (items.length === 0) {
		items.push({
			label: l10n.t('No schema configured for this file'),
			buttons: [{ iconPath: new ThemeIcon('gear'), tooltip: l10n.t('Open Settings') }],
			buttonCommands: [() => commands.executeCommand('workbench.action.openSettingsJson', ['json.schemas'])]
		});
	}

	items.push({ label: '', kind: QuickPickItemKind.Separator });
	items.push({ label: l10n.t('Learn more about JSON schema configuration...'), uri: Uri.parse('https://code.visualstudio.com/docs/languages/json#_json-schemas-and-settings') });

	const quickPick = window.createQuickPick<ShowSchemasItem>();
	logger.debug(`showSchemaList(input=${input}): quickPick → ${quickPick}`);
	quickPick.placeholder = items.length ? l10n.t('Select the schema to use for {0}', input.uri) : undefined;
	quickPick.items = items;
	logger.debug(`showSchemaList(input=${input}): quickPick.items → ${quickPick.items}`);
	quickPick.show();
	quickPick.onDidAccept(() => {
		const uri = quickPick.selectedItems[0].uri;
		if (uri) {
			commands.executeCommand('vscode.open', uri);
			quickPick.dispose();
		}
	});
	quickPick.onDidTriggerItemButton(b => {
		const index = b.item.buttons?.indexOf(b.button);
		if (index !== undefined && index >= 0 && b.item.buttonCommands && b.item.buttonCommands[index]) {
			b.item.buttonCommands[index]();
			logger.debug(`<<< Exiting showSchemaList(input=${input})`);
		}
	});
}

export function createLanguageStatusItem(documentSelector: DocumentSelector, statusRequest: (uri: string) => Promise<JSONLanguageStatus>): Disposable {
	const statusItem = languages.createLanguageStatusItem('json.projectStatus', documentSelector);
	logger.debug(`createLanguageStatusItem(documentSelector=${documentSelector},statusRequest=${statusRequest}): statusItem → ${statusItem}`);
	statusItem.name = l10n.t('JSON Validation Status');
	statusItem.severity = LanguageStatusSeverity.Information;
	logger.debug(`createLanguageStatusItem(documentSelector=${documentSelector},statusRequest=${statusRequest}): statusItem.severity → ${statusItem.severity}`);

	const showSchemasCommand = commands.registerCommand(CommandIds.showAssociatedSchemaList, showSchemaList);
	logger.debug(`createLanguageStatusItem(documentSelector=${documentSelector},statusRequest=${statusRequest}): showSchemasCommand → ${showSchemasCommand}`);

	const activeEditorListener = window.onDidChangeActiveTextEditor(() => {
		updateLanguageStatus();
	});

	logger.debug(`createLanguageStatusItem(documentSelector=${documentSelector},statusRequest=${statusRequest}): activeEditorListener → ${activeEditorListener}`);
	async function updateLanguageStatus() {
		logger.debug('>>> Entering updateLanguageStatus()');
		const document = window.activeTextEditor?.document;
		if (document) {
			try {
				statusItem.text = '$(loading~spin)';
				statusItem.detail = l10n.t('Loading JSON info');
				statusItem.command = undefined;

				const schemas = (await statusRequest(document.uri.toString())).schemas;
				logger.debug(`updateLanguageStatus(): schemas → ${schemas}`);
				statusItem.detail = undefined;
				if (schemas.length === 0) {
					statusItem.text = l10n.t('No schema validation');
					statusItem.detail = l10n.t('no JSON schema configured');
				} else if (schemas.length === 1) {
					statusItem.text = l10n.t('Schema validated');
					statusItem.detail = l10n.t('JSON schema configured');
				} else {
					statusItem.text = l10n.t('Schema validated');
					statusItem.detail = l10n.t('multiple JSON schemas configured');
				}
				statusItem.command = {
					command: CommandIds.showAssociatedSchemaList,
					title: l10n.t('Show Schemas'),
					arguments: [{ schemas, uri: document.uri.toString() } satisfies ShowSchemasInput]
				};
			} catch (e) {
				logger.error('Exception in updateLanguageStatus():', (e as Error).message, e);
				statusItem.text = l10n.t('Unable to compute used schemas: {0}', e.message);
				statusItem.detail = undefined;
				statusItem.command = undefined;
			}
		} else {
			statusItem.text = l10n.t('Unable to compute used schemas: No document');
			statusItem.detail = undefined;
			statusItem.command = undefined;
			logger.debug('<<< Exiting updateLanguageStatus()');
		}
	}

	updateLanguageStatus();

	return Disposable.from(statusItem, activeEditorListener, showSchemasCommand);
}

export function createLimitStatusItem(newItem: (limit: number) => Disposable) {
	let statusItem: Disposable | undefined;
	const activeLimits: Map<TextDocument, number> = new Map();

	const toDispose: Disposable[] = [];
	toDispose.push(window.onDidChangeActiveTextEditor(textEditor => {
		statusItem?.dispose();
		statusItem = undefined;
		const doc = textEditor?.document;
		if (doc) {
			const limit = activeLimits.get(doc);
			logger.debug(`createLimitStatusItem(newItem=${newItem}): limit → ${limit}`);
			if (limit !== undefined) {
				statusItem = newItem(limit);
			}
		}
	}));
	toDispose.push(workspace.onDidCloseTextDocument(document => {
		activeLimits.delete(document);
	}));

	function update(document: TextDocument, limitApplied: number | false) {
		logger.debug(`>>> Entering update(document=${document},limitApplied=${limitApplied})`);
		if (limitApplied === false) {
			activeLimits.delete(document);
			if (statusItem && document === window.activeTextEditor?.document) {
				statusItem.dispose();
				statusItem = undefined;
			}
		} else {
			activeLimits.set(document, limitApplied);
			if (document === window.activeTextEditor?.document) {
				if (!statusItem || limitApplied !== activeLimits.get(document)) {
					statusItem?.dispose();
					statusItem = newItem(limitApplied);
					logger.debug(`<<< Exiting update(document=${document},limitApplied=${limitApplied})`);
				}
			}
		}
	}
	return {
		update,
		dispose() {
			logger.debug('>>> Entering dispose()');
			statusItem?.dispose();
			toDispose.forEach(d => d.dispose());
			toDispose.length = 0;
			logger.debug(`dispose(): toDispose.length → ${toDispose.length}`);
			statusItem = undefined;
			activeLimits.clear();
			logger.debug('<<< Exiting dispose()');
			logger.debug(`dispose(): statusItem → ${statusItem}`);
		}
	};
}

const openSettingsCommand = 'workbench.action.openSettings';
const configureSettingsLabel = l10n.t('Configure');

export function createDocumentSymbolsLimitItem(documentSelector: DocumentSelector, settingId: string, limit: number): Disposable {
	logger.debug(`>>> Entering createDocumentSymbolsLimitItem(documentSelector=${documentSelector},settingId=${settingId},limit=${limit})`);
	const statusItem = languages.createLanguageStatusItem('json.documentSymbolsStatus', documentSelector);
	logger.debug(`createDocumentSymbolsLimitItem(documentSelector=${documentSelector},settingId=${settingId},limit=${limit}): statusItem → ${statusItem}`);
	statusItem.name = l10n.t('JSON Outline Status');
	statusItem.severity = LanguageStatusSeverity.Warning;
	logger.debug(`createDocumentSymbolsLimitItem(documentSelector=${documentSelector},settingId=${settingId},limit=${limit}): statusItem.severity → ${statusItem.severity}`);
	statusItem.text = l10n.t('Outline');
	statusItem.detail = l10n.t('only {0} document symbols shown for performance reasons', limit);
	statusItem.command = { command: openSettingsCommand, arguments: [settingId], title: configureSettingsLabel };
	logger.debug(`createDocumentSymbolsLimitItem(documentSelector=${documentSelector},settingId=${settingId},limit=${limit}): statusItem.command → ${statusItem.command}`);
	logger.debug(`<<< Exiting createDocumentSymbolsLimitItem(documentSelector=${documentSelector},settingId=${settingId},limit=${limit})`);
	return Disposable.from(statusItem);
}


export function createSchemaLoadStatusItem(newItem: (fileSchemaError: Diagnostic) => Disposable) {
	let statusItem: Disposable | undefined;
	const fileSchemaErrors: Map<string, Diagnostic> = new Map();

	const toDispose: Disposable[] = [];
	toDispose.push(window.onDidChangeActiveTextEditor(textEditor => {
		statusItem?.dispose();
		statusItem = undefined;
		const doc = textEditor?.document;
		if (doc) {
			const fileSchemaError = fileSchemaErrors.get(doc.uri.toString());
			logger.debug(`createSchemaLoadStatusItem(newItem=${newItem}): fileSchemaError → ${fileSchemaError}`);
			if (fileSchemaError !== undefined) {
				statusItem = newItem(fileSchemaError);
			}
		}
	}));
	toDispose.push(workspace.onDidCloseTextDocument(document => {
		fileSchemaErrors.delete(document.uri.toString());
	}));

	function update(uri: Uri, diagnostics: Diagnostic[]) {
		logger.debug(`>>> Entering update(uri=${uri},diagnostics=${diagnostics})`);
		const fileSchemaError = diagnostics.find(isSchemaResolveError);
		const uriString = uri.toString();
		logger.debug(`update(uri=${uri},diagnostics=${diagnostics}): fileSchemaError → ${fileSchemaError}`);
		logger.debug(`update(uri=${uri},diagnostics=${diagnostics}): uriString → ${uriString}`);

		if (fileSchemaError === undefined) {
			fileSchemaErrors.delete(uriString);
			if (statusItem && uriString === window.activeTextEditor?.document.uri.toString()) {
				statusItem.dispose();
				statusItem = undefined;
			}
		} else {
			const current = fileSchemaErrors.get(uriString);
			logger.debug(`update(uri=${uri},diagnostics=${diagnostics}): current → ${current}`);
			if (current?.message === fileSchemaError.message) {
				return;
			}
			fileSchemaErrors.set(uriString, fileSchemaError);
			if (uriString === window.activeTextEditor?.document.uri.toString()) {
				statusItem?.dispose();
				statusItem = newItem(fileSchemaError);
				logger.debug(`<<< Exiting update(uri=${uri},diagnostics=${diagnostics})`);
			}
		}
	}
	return {
		update,
		dispose() {
			statusItem?.dispose();
			toDispose.forEach(d => d.dispose());
			toDispose.length = 0;
			statusItem = undefined;
			fileSchemaErrors.clear();
		}
	};
}



export function createSchemaLoadIssueItem(documentSelector: DocumentSelector, schemaDownloadEnabled: boolean | undefined, diagnostic: Diagnostic): Disposable {
	const statusItem = languages.createLanguageStatusItem('json.documentSymbolsStatus', documentSelector);
	logger.debug(`createSchemaLoadIssueItem(documentSelector=${documentSelector},schemaDownloadEnabled=${schemaDownloadEnabled},diagnostic=${diagnostic}): statusItem → ${statusItem}`);
	statusItem.name = l10n.t('JSON Outline Status');
	statusItem.severity = LanguageStatusSeverity.Error;
	logger.debug(`createSchemaLoadIssueItem(documentSelector=${documentSelector},schemaDownloadEnabled=${schemaDownloadEnabled},diagnostic=${diagnostic}): statusItem.severity → ${statusItem.severity}`);
	statusItem.text = 'Schema download issue';
	logger.debug(`createSchemaLoadIssueItem(documentSelector=${documentSelector},schemaDownloadEnabled=${schemaDownloadEnabled},diagnostic=${diagnostic}): statusItem.text → ${statusItem.text}`);
	if (!workspace.isTrusted) {
		logger.debug(`>>> Entering createSchemaLoadIssueItem(documentSelector=${documentSelector},schemaDownloadEnabled=${schemaDownloadEnabled},diagnostic=${diagnostic})`);
		statusItem.detail = l10n.t('Workspace untrusted');
		logger.debug(`<<< Exiting createSchemaLoadIssueItem(documentSelector=${documentSelector},schemaDownloadEnabled=${schemaDownloadEnabled},diagnostic=${diagnostic})`);
		statusItem.command = { command: CommandIds.workbenchTrustManage, title: 'Configure Trust' };
	} else if (!schemaDownloadEnabled) {
		statusItem.detail = l10n.t('Download disabled');
		statusItem.command = { command: CommandIds.workbenchActionOpenSettings, arguments: [SettingIds.enableSchemaDownload], title: 'Configure' };
	} else if (typeof diagnostic.code === 'number' && diagnostic.code === ErrorCodes.UntrustedSchemaError) {
		statusItem.detail = l10n.t('Location untrusted');
		const schemaUri = diagnostic.relatedInformation?.[0]?.location.uri;
		if (schemaUri) {
			statusItem.command = { command: CommandIds.configureTrustedDomainsCommandId, arguments: [schemaUri.toString()], title: 'Configure Trusted Domains' };
		} else {
			statusItem.command = { command: CommandIds.workbenchActionOpenSettings, arguments: [SettingIds.trustedDomains], title: 'Configure Trusted Domains' };
		}
	} else {
		statusItem.detail = l10n.t('Unable to resolve schema');
		statusItem.command = { command: CommandIds.retryResolveSchemaCommandId, title: 'Retry' };
	}
	return Disposable.from(statusItem);
}


