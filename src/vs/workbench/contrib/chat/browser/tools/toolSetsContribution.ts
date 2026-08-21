/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isFalsyOrEmpty } from '../../../../../base/common/arrays.js';
import { CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { Event } from '../../../../../base/common/event.js';
import { Iterable } from '../../../../../base/common/iterator.js';
import { Disposable, DisposableStore, toDisposable } from '../../../../../base/common/lifecycle.js';
import { observableFromEvent, observableSignalFromEvent, autorun, transaction } from '../../../../../base/common/observable.js';
import { basename, joinPath } from '../../../../../base/common/resources.js';
import { isFalsyOrWhitespace } from '../../../../../base/common/strings.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { assertType, isObject } from '../../../../../base/common/types.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId } from '../../../../../platform/actions/common/actions.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IQuickInputService, IQuickPickItem } from '../../../../../platform/quickinput/common/quickInput.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import { ILifecycleService, LifecyclePhase } from '../../../../services/lifecycle/common/lifecycle.js';
import { IUserDataProfileService } from '../../../../services/userDataProfile/common/userDataProfile.js';
import { CHAT_CATEGORY, CHAT_CONFIG_MENU_ID } from '../actions/chatActions.js';
import { ILanguageModelToolsService, IToolData, IToolSet, isToolSet, ToolAndToolSetEnablementMap, ToolDataSource } from '../../common/tools/languageModelToolsService.js';
import { IRawToolSetContribution } from '../../common/tools/languageModelToolsContribution.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { Codicon, getAllCodicons } from '../../../../../base/common/codicons.js';
import { isValidBasename } from '../../../../../base/common/extpath.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { parse } from '../../../../../base/common/jsonc.js';
import { IJSONSchema } from '../../../../../base/common/jsonSchema.js';
import * as JSONContributionRegistry from '../../../../../platform/jsonschemas/common/jsonContributionRegistry.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { ChatViewId, IChatWidgetService } from '../chat.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';

const toolEnumValues: string[] = [];
const toolEnumDescriptions: string[] = [];

const toolSetSchemaId = 'vscode://schemas/toolsets';
const toolSetsSchema: IJSONSchema = {
	id: toolSetSchemaId,
	allowComments: true,
	allowTrailingCommas: true,
	defaultSnippets: [{
		label: localize('schema.default', "Empty tool set"),
		body: { '${1:toolSetName}': { 'tools': ['${2:someTool}', '${3:anotherTool}'], 'description': '${4:description}', 'icon': '${5:tools}' } }
	}],
	type: 'object',
	description: localize('toolsetSchema.json', 'User tool sets configuration'),

	additionalProperties: {
		type: 'object',
		required: ['tools'],
		additionalProperties: false,
		properties: {
			tools: {
				description: localize('schema.tools', "A list of tools or tool sets to include in this tool set. Cannot be empty and must reference tools the way they are referenced in prompts."),
				type: 'array',
				minItems: 1,
				items: {
					type: 'string',
					enum: toolEnumValues,
					enumDescriptions: toolEnumDescriptions,
				}
			},
			icon: {
				description: localize('schema.icon', 'Icon to use for this tool set in the UI. Uses the "\\$(name)"-syntax, like "\\$(zap)"'),
				type: 'string',
				enum: Array.from(getAllCodicons(), icon => icon.id),
				markdownEnumDescriptions: Array.from(getAllCodicons(), icon => `$(${icon.id})`),
			},
			description: {
				description: localize('schema.description', "A short description of this tool set."),
				type: 'string'
			},
		},
	}
};

const reg = Registry.as<JSONContributionRegistry.IJSONContributionRegistry>(JSONContributionRegistry.Extensions.JSONContribution);


export abstract class RawToolSetsShape {

	static readonly suffix = '.toolsets.jsonc';

	static isToolSetFileName(uri: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering isToolSetFileName(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting isToolSetFileName(uri=${uri})`);
		return basename(uri).endsWith(RawToolSetsShape.suffix);
	}

	static from(data: unknown, logService: ILogService) {
		consoleObservableLogger.debug(`>>> Entering from(data=${data},logService=${logService})`);
		if (!isObject(data)) {
			throw new Error(`Invalid tool set data`);
		}

		const map = new Map<string, Exclude<IRawToolSetContribution, 'name'>>();
		consoleObservableLogger.debug(`from(data=${data},logService=${logService}): map → ${map}`);

		for (const [name, value] of Object.entries(data as RawToolSetsShape)) {

			if (isFalsyOrWhitespace(name)) {
				logService.error(`Tool set name cannot be empty`);
			}
			if (isFalsyOrEmpty(value.tools)) {
				logService.error(`Tool set '${name}' cannot have an empty tools array`);
			}

			map.set(name, {
				name,
				tools: value.tools,
				description: value.description,
				icon: value.icon,
			});
		}

		consoleObservableLogger.debug(`<<< Exiting from(data=${data},logService=${logService})`);
		return new class extends RawToolSetsShape { }(map);
	}

	entries: ReadonlyMap<string, Exclude<IRawToolSetContribution, 'name'>>;

	private constructor(entries: Map<string, Exclude<IRawToolSetContribution, 'name'>>) {
		consoleObservableLogger.debug(`>>> Entering constructor(entries=${entries})`);
		this.entries = Object.freeze(new Map(entries));
		consoleObservableLogger.debug(`<<< Exiting constructor(entries=${entries})`);
	}
}

export class UserToolSetsContributions extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'chat.userToolSets';

	constructor(
		@IExtensionService extensionService: IExtensionService,
		@ILifecycleService lifecycleService: ILifecycleService,
		@ILanguageModelToolsService private readonly _languageModelToolsService: ILanguageModelToolsService,
		@IUserDataProfileService private readonly _userDataProfileService: IUserDataProfileService,
		@IFileService private readonly _fileService: IFileService,
		@ILogService private readonly _logService: ILogService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(extensionService=${extensionService},lifecycleService=${lifecycleService},_languageModelToolsService=${_languageModelToolsService},_userDataProfileService=${_userDataProfileService},_fileService=${_fileService},_logService=${_logService})`);
		Promise.allSettled([
			extensionService.whenInstalledExtensionsRegistered,
			lifecycleService.when(LifecyclePhase.Restored)
		]).then(() => this._initToolSets());

		const toolsObs = observableFromEvent(this, _languageModelToolsService.onDidChangeTools, () => Array.from(_languageModelToolsService.getAllToolsIncludingDisabled()));
		consoleObservableLogger.debug(`constructor(extensionService=${extensionService},lifecycleService=${lifecycleService},_languageModelToolsService=${_languageModelToolsService},_userDataProfileService=${_userDataProfileService},_fileService=${_fileService},_logService=${_logService}): toolsObs → ${toolsObs}`);
		const store = this._store.add(new DisposableStore());
		consoleObservableLogger.debug(`constructor(extensionService=${extensionService},lifecycleService=${lifecycleService},_languageModelToolsService=${_languageModelToolsService},_userDataProfileService=${_userDataProfileService},_fileService=${_fileService},_logService=${_logService}): store → ${store}`);

		this._store.add(autorun(r => {
			const tools = toolsObs.read(r);
			consoleObservableLogger.debug(`constructor(extensionService=${extensionService},lifecycleService=${lifecycleService},_languageModelToolsService=${_languageModelToolsService},_userDataProfileService=${_userDataProfileService},_fileService=${_fileService},_logService=${_logService}): tools → ${tools}`);
			const toolSets = this._languageModelToolsService.toolSets.read(r);
			consoleObservableLogger.debug(`constructor(extensionService=${extensionService},lifecycleService=${lifecycleService},_languageModelToolsService=${_languageModelToolsService},_userDataProfileService=${_userDataProfileService},_fileService=${_fileService},_logService=${_logService}): toolSets → ${toolSets}`);


			type ToolDesc = {
				name: string;
				sourceLabel: string;
				sourceOrdinal: number;
				description?: string;
			};

			const data: ToolDesc[] = [];
			for (const tool of tools) {
				if (tool.canBeReferencedInPrompt) {
					data.push({
						name: this._languageModelToolsService.getFullReferenceName(tool),
						sourceLabel: ToolDataSource.classify(tool.source).label,
						sourceOrdinal: ToolDataSource.classify(tool.source).ordinal,
						description: tool.userDescription ?? tool.modelDescription
					});
				}
			}
			for (const toolSet of toolSets) {
				data.push({
					name: this._languageModelToolsService.getFullReferenceName(toolSet),
					sourceLabel: ToolDataSource.classify(toolSet.source).label,
					sourceOrdinal: ToolDataSource.classify(toolSet.source).ordinal,
					description: toolSet.description
				});
			}

			toolEnumValues.length = 0;
			consoleObservableLogger.debug(`constructor(extensionService=${extensionService},lifecycleService=${lifecycleService},_languageModelToolsService=${_languageModelToolsService},_userDataProfileService=${_userDataProfileService},_fileService=${_fileService},_logService=${_logService}): toolEnumValues.length → ${toolEnumValues.length}`);
			consoleObservableLogger.debug(`constructor(extensionService=${extensionService},lifecycleService=${lifecycleService},_languageModelToolsService=${_languageModelToolsService},_userDataProfileService=${_userDataProfileService},_fileService=${_fileService},_logService=${_logService}): toolEnumDescriptions.length → ${toolEnumDescriptions.length}`);
			toolEnumDescriptions.length = 0;

			data.sort((a, b) => {
				if (a.sourceOrdinal !== b.sourceOrdinal) {
					return a.sourceOrdinal - b.sourceOrdinal;
				}
				if (a.sourceLabel !== b.sourceLabel) {
					return a.sourceLabel.localeCompare(b.sourceLabel);
				}
				return a.name.localeCompare(b.name);
			});

			for (const item of data) {
				toolEnumValues.push(item.name);
				toolEnumDescriptions.push(localize('tool.description', "{1} ({0})\n\n{2}", item.sourceLabel, item.name, item.description));
			}

			store.clear(); // reset old schema
			reg.registerSchema(toolSetSchemaId, toolSetsSchema, store);
		}));

	consoleObservableLogger.debug(`<<< Exiting constructor(extensionService=${extensionService},lifecycleService=${lifecycleService},_languageModelToolsService=${_languageModelToolsService},_userDataProfileService=${_userDataProfileService},_fileService=${_fileService},_logService=${_logService})`);
	}

	private _initToolSets(): void {

		const promptFolder = observableFromEvent(this, this._userDataProfileService.onDidChangeCurrentProfile, () => this._userDataProfileService.currentProfile.promptsHome);
		consoleObservableLogger.debug(`_initToolSets(): promptFolder → ${promptFolder}`);

		const toolsSig = observableSignalFromEvent(this, this._languageModelToolsService.onDidChangeTools);
		consoleObservableLogger.debug(`_initToolSets(): toolsSig → ${toolsSig}`);
		const fileEventSig = observableSignalFromEvent(this, Event.filter(this._fileService.onDidFilesChange, e => e.affects(promptFolder.get())));
		consoleObservableLogger.debug(`_initToolSets(): fileEventSig → ${fileEventSig}`);

		const store = this._store.add(new DisposableStore());
		consoleObservableLogger.debug(`_initToolSets(): store → ${store}`);

		const getFilesInFolder = async (folder: URI) => {
			consoleObservableLogger.debug('>>> Entering _initToolSets()');
			try {
				consoleObservableLogger.debug(`>>> Entering getFilesInFolder(folder=${folder})`);
				consoleObservableLogger.debug(`<<< Exiting getFilesInFolder(folder=${folder})`);
				return (await this._fileService.resolve(folder)).children ?? [];
			} catch (err) {
				return []; // folder does not exist or cannot be read
			consoleObservableLogger.error('Exception in _initToolSets():', (err as Error).message, err);
			consoleObservableLogger.debug('<<< Exiting _initToolSets()');
			}
		};

		this._store.add(autorun(async r => {

			store.clear();

			toolsSig.read(r); // SIGNALS
			fileEventSig.read(r);

			const uri = promptFolder.read(r);
			consoleObservableLogger.debug(`_initToolSets(): uri → ${uri}`);

			const cts = new CancellationTokenSource();
			consoleObservableLogger.debug(`_initToolSets(): cts → ${cts}`);
			store.add(toDisposable(() => cts.dispose(true)));

			const entries = await getFilesInFolder(uri);
			consoleObservableLogger.debug(`_initToolSets(): entries → ${entries}`);

			if (cts.token.isCancellationRequested) {
				return;
			}

			for (const entry of entries) {

				if (!entry.isFile || !RawToolSetsShape.isToolSetFileName(entry.resource)) {
					// not interesting
					continue;
				}

				// watch this file
				store.add(this._fileService.watch(entry.resource));

				let data: RawToolSetsShape | undefined;
				try {
					const content = await this._fileService.readFile(entry.resource, undefined, cts.token);
					consoleObservableLogger.debug(`_initToolSets(): content → ${content}`);
					const rawObj = parse(content.value.toString());
					consoleObservableLogger.debug(`_initToolSets(): rawObj → ${rawObj}`);
					data = RawToolSetsShape.from(rawObj, this._logService);

				} catch (err) {
					this._logService.error(`Error reading tool set file ${entry.resource.toString()}:`, err);
					continue;
				}

				if (cts.token.isCancellationRequested) {
					return;
				}

				for (const [name, value] of data.entries) {

					const tools: IToolData[] = [];
					const toolSets: IToolSet[] = [];
					value.tools.forEach(name => {
						// Resolve by full reference name first. This handles qualified names
						// (e.g. `vscode/memory`, `github/*`) as well as unqualified names
						// (e.g. `memory`) via their aliases.
						const toolOrToolSet = this._languageModelToolsService.getToolByFullReferenceName(name);
						if (isToolSet(toolOrToolSet)) {
							toolSets.push(toolOrToolSet);
							return;
						} else if (toolOrToolSet) {
							tools.push(toolOrToolSet);
							return;
						}
						// Fall back to legacy lookup by unqualified reference name.
						const tool = this._languageModelToolsService.getToolByName(name);
						if (tool) {
							tools.push(tool);
							return;
						}
						const toolSet = this._languageModelToolsService.getToolSetByName(name);
						if (toolSet) {
							toolSets.push(toolSet);
							return;
						}
					});

					if (tools.length === 0 && toolSets.length === 0) {
						// NO tools in this set
						continue;
					}

					const toolset = this._languageModelToolsService.createToolSet(
						{ type: 'user', file: entry.resource, label: basename(entry.resource) },
						`user/${entry.resource.toString()}/${name}`,
						name,
						{
							// toolReferenceName: value.referenceName,
							icon: value.icon ? ThemeIcon.fromId(value.icon) : undefined,
							description: value.description,
							deprecated: true,
						}
					);

					consoleObservableLogger.debug(`_initToolSets(): toolset → ${toolset}`);
					transaction(tx => {
						store.add(toolset);
						tools.forEach(tool => store.add(toolset.addTool(tool, tx)));
						toolSets.forEach(toolSet => store.add(toolset.addToolSet(toolSet, tx)));
					});
				}
			}
		}));
	}
}

export interface IConfigureToolSetsOptions {
	readonly selection?: ToolAndToolSetEnablementMap;
}

function getSelectionFromArg(arg: unknown): ToolAndToolSetEnablementMap | undefined {
	if (!isObject(arg)) {
		consoleObservableLogger.debug(`>>> Entering getSelectionFromArg(arg=${arg})`);
		consoleObservableLogger.debug(`<<< Exiting getSelectionFromArg(arg=${arg})`);
		return undefined;
	}

	const selection = (arg as IConfigureToolSetsOptions).selection;
	consoleObservableLogger.debug(`getSelectionFromArg(arg=${arg}): selection → ${selection}`);
	if (!(selection instanceof ToolAndToolSetEnablementMap)) {
		return undefined;
	}

	return selection;
}

export function getEnabledSelectionReferences(selection: ToolAndToolSetEnablementMap, toolsService: ILanguageModelToolsService): string[] {
	const enabledToolSets: IToolSet[] = [];
	const enabledTools: IToolData[] = [];

	for (const [item, enabled] of selection) {
		consoleObservableLogger.debug(`>>> Entering getEnabledSelectionReferences(selection=${selection},toolsService=${toolsService})`);
		if (!enabled) {
			continue;
		}

		if (isToolSet(item)) {
			// Only serialize a tool set when none of its member tools are explicitly
			// unchecked in the selection. A partially-deselected tool set would otherwise
			// silently re-enable the deselected member tools, matching the guard in
			// `toFullReferenceNames`. Members absent from the map inherit the tool set's state.
			if (Iterable.every(item.getTools(), tool => selection.get(tool) !== false)) {
				enabledToolSets.push(item);
			}
		} else {
			enabledTools.push(item);
		consoleObservableLogger.debug(`<<< Exiting getEnabledSelectionReferences(selection=${selection},toolsService=${toolsService})`);
		}
	}

	const coveredToolIds = new Set<string>();
	consoleObservableLogger.debug(`getEnabledSelectionReferences(selection=${selection},toolsService=${toolsService}): coveredToolIds → ${coveredToolIds}`);
	for (const toolSet of enabledToolSets) {
		for (const tool of toolSet.getTools()) {
			coveredToolIds.add(tool.id);
		}
	}

	const references: string[] = [];
	const seen = new Set<string>();
	consoleObservableLogger.debug(`getEnabledSelectionReferences(selection=${selection},toolsService=${toolsService}): seen → ${seen}`);
	const addReference = (referenceName: string) => {
		consoleObservableLogger.debug(`>>> Entering addReference(referenceName=${referenceName})`);
		if (seen.has(referenceName)) {
			return;
		}
		seen.add(referenceName);
		references.push(referenceName);
		consoleObservableLogger.debug(`<<< Exiting addReference(referenceName=${referenceName})`);
	};

	for (const toolSet of enabledToolSets) {
		addReference(toolsService.getFullReferenceName(toolSet));
	}

	for (const tool of enabledTools) {
		if (coveredToolIds.has(tool.id)) {
			continue;
		}
		// `getFullReferenceName` already returns the qualified `toolSet/tool` name for tools
		// that belong to a non-user tool set, even when the tool is not independently
		// referenceable in prompts. Only include the tool when the reference round-trips, which
		// filters out orphan tools that cannot be referenced at all.
		const referenceName = toolsService.getFullReferenceName(tool);
		consoleObservableLogger.debug(`getEnabledSelectionReferences(selection=${selection},toolsService=${toolsService}): referenceName → ${referenceName}`);
		if (toolsService.getToolByFullReferenceName(referenceName) !== tool) {
			continue;
		}
		addReference(referenceName);
	}

	return references;
}

export function createToolSetFileContents(toolSetName: string, toolReferences: readonly string[]): string {
	consoleObservableLogger.debug(`>>> Entering createToolSetFileContents(toolSetName=${toolSetName},toolReferences=${toolReferences})`);
	const serializedReferences = toolReferences.map(reference => `\t\t\t${JSON.stringify(reference)}`).join(',\n');
	consoleObservableLogger.debug(`createToolSetFileContents(toolSetName=${toolSetName},toolReferences=${toolReferences}): serializedReferences → ${serializedReferences}`);

	consoleObservableLogger.debug(`<<< Exiting createToolSetFileContents(toolSetName=${toolSetName},toolReferences=${toolReferences})`);
	return [
		'{',
		`\t${JSON.stringify(toolSetName)}: {`,
		'\t\t"tools": [',
		serializedReferences,
		'\t\t],',
		'\t\t"description": "",',
		'\t\t"icon": "tools"',
		'\t}',
		'}',
	].join('\n');
}

export function deleteToolSetFromFileContents(rawContents: string, toolSetName: string): { contents: string; isEmpty: boolean } | undefined {
	const parsed = parse(rawContents);
	consoleObservableLogger.debug(`deleteToolSetFromFileContents(rawContents=${rawContents},toolSetName=${toolSetName}): parsed → ${parsed}`);
	if (!isObject(parsed)) {
		consoleObservableLogger.debug(`>>> Entering deleteToolSetFromFileContents(rawContents=${rawContents},toolSetName=${toolSetName})`);
		consoleObservableLogger.debug(`<<< Exiting deleteToolSetFromFileContents(rawContents=${rawContents},toolSetName=${toolSetName})`);
		return undefined;
	}

	const record = parsed as Record<string, unknown>;
	if (!Object.hasOwn(record, toolSetName)) {
		return undefined;
	}

	delete record[toolSetName];
	return { contents: JSON.stringify(record, undefined, '\t'), isEmpty: Object.keys(record).length === 0 };
}

// ---- actions

export class ConfigureToolSets extends Action2 {

	static readonly ID = 'chat.configureToolSets';

	constructor() {
		super({
			id: ConfigureToolSets.ID,
			title: localize2('chat.configureToolSets', 'Configure Tool Sets...'),
			shortTitle: localize('chat.configureToolSets.short', "Tool Sets"),
			category: CHAT_CATEGORY,
			f1: true,
			precondition: ContextKeyExpr.and(ChatContextKeys.enabled, ChatContextKeys.Tools.toolsCount.greater(0)),
			menu: [{
				id: CHAT_CONFIG_MENU_ID,
				when: ContextKeyExpr.equals('view', ChatViewId),
				order: 11,
				group: '2_level'
			},
			{
				id: MenuId.ViewTitle,
				when: ContextKeyExpr.and(ChatContextKeys.enabled, ContextKeyExpr.equals('view', ChatViewId)),
				order: 11,
				group: '2_level'
			}],
		});
	}

	override async run(accessor: ServicesAccessor, options?: IConfigureToolSetsOptions): Promise<void> {

		const toolsService = accessor.get(ILanguageModelToolsService);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): toolsService → ${toolsService}`);
		const quickInputService = accessor.get(IQuickInputService);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): quickInputService → ${quickInputService}`);
		const editorService = accessor.get(IEditorService);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): editorService → ${editorService}`);
		const userDataProfileService = accessor.get(IUserDataProfileService);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): userDataProfileService → ${userDataProfileService}`);
		const fileService = accessor.get(IFileService);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): fileService → ${fileService}`);
		const textFileService = accessor.get(ITextFileService);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): textFileService → ${textFileService}`);
		const chatWidgetService = accessor.get(IChatWidgetService);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): chatWidgetService → ${chatWidgetService}`);

		const picks: (IQuickPickItem & { toolset?: IToolSet; kind: 'createFromSelection' | 'createNewFile' | 'existing' })[] = [];
		// When the command is invoked without an explicit selection (e.g. from F1 or the chat
		// view title menu), fall back to the tool selection of the active chat widget.
		const currentSelection = getSelectionFromArg(options)
			?? chatWidgetService.lastFocusedWidget?.input.selectedToolsModel.entriesMap.get()
			?? ToolAndToolSetEnablementMap.fromEntries([]);
		const selectedReferences = getEnabledSelectionReferences(currentSelection, toolsService);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): currentSelection → ${currentSelection}`);
		consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): selectedReferences → ${selectedReferences}`);

		if (selectedReferences.length > 0) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},options=${options})`);
			picks.push({
				label: localize('chat.configureToolSets.createFromCurrentSelection', "Create from current selection..."),
				kind: 'createFromSelection',
				alwaysShow: true,
				iconClass: ThemeIcon.asClassName(Codicon.plus)
			});
		}

		picks.push({
			label: localize('chat.configureToolSets.add', 'Create new tool sets file...'),
			kind: 'createNewFile',
			alwaysShow: true,
			iconClass: ThemeIcon.asClassName(Codicon.plus)
		});
		const startTime: number = Date.now();

		for (const toolSet of toolsService.toolSets.get()) {
			if (toolSet.source.type !== 'user') {
				continue;
			}

			picks.push({
				label: toolSet.referenceName,
				kind: 'existing',
				toolset: toolSet,
				tooltip: toolSet.description,
				iconClass: ThemeIcon.asClassName(toolSet.icon)
			});
		}

		const pick = await quickInputService.pick(picks, {
			canPickMany: false,
			placeHolder: localize('chat.configureToolSets.placeholder', 'Select a tool set to configure'),
		});

		if (!pick) {
			consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): pick → ${pick}`);
			return; // user cancelled
		}

		let resource: URI | undefined;

		if (!pick.toolset) {

			const name = await quickInputService.input({
				placeHolder: localize('input.placeholder', "Type tool sets file name"),
				validateInput: async (input) => {
					if (!input) {
						return localize('bad_name1', "Invalid file name");
					}
					if (!isValidBasename(input)) {
						return localize('bad_name2', "'{0}' is not a valid file name", input);
					}
					if (pick.kind === 'createFromSelection') {
						const candidate = joinPath(userDataProfileService.currentProfile.promptsHome, `${input}${RawToolSetsShape.suffix}`);
						consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): candidate → ${candidate}`);
						if (await fileService.exists(candidate)) {
							return localize('chat.configureToolSets.fileAlreadyExists', "A file with this name already exists");
						}
					}
					return undefined;
				}
			});

			consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): name → ${name}`);
			if (isFalsyOrWhitespace(name)) {
				return; // user cancelled
			}

			resource = joinPath(userDataProfileService.currentProfile.promptsHome, `${name}${RawToolSetsShape.suffix}`);

			if (pick.kind === 'createFromSelection') {
				const toolSetName = await quickInputService.input({
					placeHolder: localize('toolSetName.placeholder', "Type new tool set name"),
					validateInput: async (input) => {
						if (isFalsyOrWhitespace(input)) {
							return localize('toolSetName.bad_name', "Tool set name cannot be empty");
						}
						return undefined;
					}
				});

				consoleObservableLogger.debug(`run(accessor=${accessor},options=${options}): toolSetName → ${toolSetName}`);
				if (!toolSetName || isFalsyOrWhitespace(toolSetName)) {
					return;
				}

				await textFileService.write(resource, createToolSetFileContents(toolSetName, selectedReferences));
			} else if (!await fileService.exists(resource)) {
				await textFileService.write(resource, [
					'// Place your tool sets here...',
					'// Example:',
					'// {',
					'// \t"toolSetName": {',
					'// \t\t"tools": [',
					'// \t\t\t"someTool",',
					'// \t\t\t"anotherTool"',
					'// \t\t],',
					'// \t\t"description": "description",',
					'// \t\t"icon": "tools"',
					'// \t}',
					'// }',
				].join('\n'));
			}

		} else {
			assertType(pick.toolset.source.type === 'user');
			resource = pick.toolset.source.file;
		}

		await editorService.openEditor({ resource, options: { pinned: true } });
	}
}
