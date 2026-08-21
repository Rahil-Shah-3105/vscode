consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { IPosition, Position } from '../../../../../editor/common/core/position.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { OffsetRange } from '../../../../../editor/common/core/ranges/offsetRange.js';
import { IChatVariablesService, IDynamicVariable } from '../attachments/chatVariables.js';
import { ChatAgentLocation, ChatModeKind } from '../constants.js';
import { getChatSessionType } from '../model/chatUri.js';
import { IChatAgentAttachmentCapabilities, IChatAgentData, IChatAgentService } from '../participants/chatAgents.js';
import { IChatSlashCommandService } from '../participants/chatSlashCommands.js';
import { IPromptsService, matchesSessionType } from '../promptSyntax/service/promptsService.js';
import { ToolAndToolSetEnablementMap, IToolData, IToolSet, isToolSet } from '../tools/languageModelToolsService.js';
import { ChatRequestAgentPart, ChatRequestAgentSubcommandPart, ChatRequestDynamicVariablePart, ChatRequestSlashCommandPart, ChatRequestSlashPromptPart, ChatRequestTextPart, ChatRequestToolPart, ChatRequestToolSetPart, IParsedChatRequest, IParsedChatRequestPart, chatAgentLeader, chatSubcommandLeader, chatVariableLeader } from './chatParserTypes.js';

export const agentReg = /^@([\w_\-\.]+)(?=(\s|$|\b))/i; // An @-agent
export const variableReg = /^#([\w_\-]+)(:\d+)?(?=(\s|$|\b))/i; // A #-variable with an optional numeric : arg (@response:2)
export const slashReg = /^\/([\p{L}\d_\-\.:]+)(?=(\s|$|\b))/iu; // A / command

export interface IChatParserContext {
	/** Used only as a disambiguator, when the query references an agent that has a duplicate with the same name. */
	selectedAgent?: IChatAgentData;
	mode?: ChatModeKind;
	/** Parse as this agent, even when it does not appear in the query text */
	forcedAgent?: IChatAgentData;
	attachmentCapabilities?: IChatAgentAttachmentCapabilities;
	sessionType?: string;
}

export class ChatRequestParser {
	constructor(
		@IChatAgentService private readonly agentService: IChatAgentService,
		@IChatVariablesService private readonly variableService: IChatVariablesService,
		@IChatSlashCommandService private readonly slashCommandService: IChatSlashCommandService,
		@IPromptsService private readonly promptsService: IPromptsService,
	) { }

	parseChatRequest(sessionResource: URI, message: string, location: ChatAgentLocation = ChatAgentLocation.Chat, context: IChatParserContext = {}): IParsedChatRequest {
		const references = this.variableService.getDynamicVariables(sessionResource); // must access this list before any async calls
		consoleObservableLogger.debug(`parseChatRequest(sessionResource=${sessionResource},message=${message},location=${location},context=${context}): references → ${references}`);
		const selectedToolAndToolSets = this.variableService.getSelectedToolAndToolSets(sessionResource);
		consoleObservableLogger.debug(`parseChatRequest(sessionResource=${sessionResource},message=${message},location=${location},context=${context}): selectedToolAndToolSets → ${selectedToolAndToolSets}`);
		if (!context.sessionType) {
			consoleObservableLogger.debug(`>>> Entering parseChatRequest(sessionResource=${sessionResource},message=${message},location=${location},context=${context})`);
			consoleObservableLogger.debug(`<<< Exiting parseChatRequest(sessionResource=${sessionResource},message=${message},location=${location},context=${context})`);
			context = { ...context, sessionType: getChatSessionType(sessionResource) };
		}
		consoleObservableLogger.debug(`parseChatRequest(sessionResource=${sessionResource},message=${message},location=${location},context=${context}): context → ${context}`);
		return this.parseChatRequestWithReferences(references, selectedToolAndToolSets, message, location, context);
	}

	parseChatRequestWithReferences(references: ReadonlyArray<IDynamicVariable>, selectedToolAndToolSets: ToolAndToolSetEnablementMap, message: string, location: ChatAgentLocation = ChatAgentLocation.Chat, context?: IChatParserContext): IParsedChatRequest {
		const parts: IParsedChatRequestPart[] = [];
		const toolsByName = new Map<string, IToolData>();
		consoleObservableLogger.debug(`parseChatRequestWithReferences(references=${references},selectedToolAndToolSets=${selectedToolAndToolSets},message=${message},location=${location},context=${context}): toolsByName → ${toolsByName}`);
		const toolSetsByName = new Map<string, IToolSet>();
		consoleObservableLogger.debug(`parseChatRequestWithReferences(references=${references},selectedToolAndToolSets=${selectedToolAndToolSets},message=${message},location=${location},context=${context}): toolSetsByName → ${toolSetsByName}`);
		for (const [entry, enabled] of selectedToolAndToolSets) {
			consoleObservableLogger.debug(`>>> Entering parseChatRequestWithReferences(references=${references},selectedToolAndToolSets=${selectedToolAndToolSets},message=${message},location=${location},context=${context})`);
			if (enabled) {
				if (isToolSet(entry)) {
					toolSetsByName.set(entry.referenceName, entry);
				} else {
					toolsByName.set(entry.toolReferenceName ?? entry.displayName, entry);
				}
			consoleObservableLogger.debug(`<<< Exiting parseChatRequestWithReferences(references=${references},selectedToolAndToolSets=${selectedToolAndToolSets},message=${message},location=${location},context=${context})`);
			}
		}

		let lineNumber = 1;
		let column = 1;
		consoleObservableLogger.debug(`parseChatRequestWithReferences(references=${references},selectedToolAndToolSets=${selectedToolAndToolSets},message=${message},location=${location},context=${context}): column → ${column}`);
		for (let i = 0; i < message.length; i++) {
			const previousChar = message.charAt(i - 1);
			consoleObservableLogger.debug(`parseChatRequestWithReferences(references=${references},selectedToolAndToolSets=${selectedToolAndToolSets},message=${message},location=${location},context=${context}): previousChar → ${previousChar}`);
			const char = message.charAt(i);
			consoleObservableLogger.debug(`parseChatRequestWithReferences(references=${references},selectedToolAndToolSets=${selectedToolAndToolSets},message=${message},location=${location},context=${context}): char → ${char}`);
			let newPart: IParsedChatRequestPart | undefined;
			if (previousChar.match(/\s/) || i === 0) {
				if (char === chatVariableLeader) {
					newPart = this.tryToParseVariable(message.slice(i), i, new Position(lineNumber, column), parts, toolsByName, toolSetsByName);
				} else if (char === chatAgentLeader) {
					newPart = this.tryToParseAgent(message.slice(i), message, i, new Position(lineNumber, column), parts, location, context);
				} else if (char === chatSubcommandLeader) {
					newPart = this.tryToParseSlashCommand(message.slice(i), message, i, new Position(lineNumber, column), parts, location, context);
				}

				if (!newPart) {
					newPart = this.tryToParseDynamicVariable(message.slice(i), i, new Position(lineNumber, column), references);
				}
			}

			if (newPart) {
				if (i !== 0) {
					// Insert a part for all the text we passed over, then insert the new parsed part
					const previousPart = parts.at(-1);
					consoleObservableLogger.debug(`parseChatRequestWithReferences(references=${references},selectedToolAndToolSets=${selectedToolAndToolSets},message=${message},location=${location},context=${context}): previousPart → ${previousPart}`);
					const previousPartEnd = previousPart?.range.endExclusive ?? 0;
					const previousPartEditorRangeEndLine = previousPart?.editorRange.endLineNumber ?? 1;
					const previousPartEditorRangeEndCol = previousPart?.editorRange.endColumn ?? 1;
					parts.push(new ChatRequestTextPart(
						new OffsetRange(previousPartEnd, i),
						new Range(previousPartEditorRangeEndLine, previousPartEditorRangeEndCol, lineNumber, column),
						message.slice(previousPartEnd, i)));
				}

				parts.push(newPart);
			}

			if (char === '\n') {
				lineNumber++;
				column = 1;
			} else {
				column++;
			}
		}

		const lastPart = parts.at(-1);
		consoleObservableLogger.debug(`parseChatRequestWithReferences(references=${references},selectedToolAndToolSets=${selectedToolAndToolSets},message=${message},location=${location},context=${context}): lastPart → ${lastPart}`);
		const lastPartEnd = lastPart?.range.endExclusive ?? 0;
		if (lastPartEnd < message.length) {
			parts.push(new ChatRequestTextPart(
				new OffsetRange(lastPartEnd, message.length),
				new Range(lastPart?.editorRange.endLineNumber ?? 1, lastPart?.editorRange.endColumn ?? 1, lineNumber, column),
				message.slice(lastPartEnd, message.length)));
		}

		return {
			parts,
			text: message,
		};
	}

	private tryToParseAgent(message: string, fullMessage: string, offset: number, position: IPosition, parts: Array<IParsedChatRequestPart>, location: ChatAgentLocation, context: IChatParserContext | undefined): ChatRequestAgentPart | undefined {
		const nextAgentMatch = message.match(agentReg);
		consoleObservableLogger.debug(`tryToParseAgent(message=${message},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): nextAgentMatch → ${nextAgentMatch}`);
		if (!nextAgentMatch) {
			consoleObservableLogger.debug(`>>> Entering tryToParseAgent(message=${message},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context})`);
			consoleObservableLogger.debug(`<<< Exiting tryToParseAgent(message=${message},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context})`);
			return;
		}

		const [full, name] = nextAgentMatch;
		const agentRange = new OffsetRange(offset, offset + full.length);
		consoleObservableLogger.debug(`tryToParseAgent(message=${message},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): agentRange → ${agentRange}`);
		const agentEditorRange = new Range(position.lineNumber, position.column, position.lineNumber, position.column + full.length);
		consoleObservableLogger.debug(`tryToParseAgent(message=${message},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): agentEditorRange → ${agentEditorRange}`);

		let agents = this.agentService.getAgentsByName(name);
		consoleObservableLogger.debug(`tryToParseAgent(message=${message},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): agents → ${agents}`);
		if (!agents.length) {
			const fqAgent = this.agentService.getAgentByFullyQualifiedId(name);
			consoleObservableLogger.debug(`tryToParseAgent(message=${message},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): fqAgent → ${fqAgent}`);
			if (fqAgent) {
				agents = [fqAgent];
			}
		}

		// If there is more than one agent with this name, and the user picked it from the suggest widget, then the selected agent should be in the
		// context and we use that one.
		const agent = agents.length > 1 && context?.selectedAgent ?
			context.selectedAgent :
			agents.find((a) => a.locations.includes(location));
		if (!agent) {
			return;
		}

		if (context?.mode && !agent.modes.includes(context.mode)) {
			return;
		}

		if (parts.some(p => p instanceof ChatRequestAgentPart)) {
			// Only one agent allowed
			return;
		}

		// The agent must come first
		if (parts.some(p => (p instanceof ChatRequestTextPart && p.text.trim() !== '') || !(p instanceof ChatRequestAgentPart))) {
			return;
		}

		const previousPart = parts.at(-1);
		consoleObservableLogger.debug(`tryToParseAgent(message=${message},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): previousPart → ${previousPart}`);
		const previousPartEnd = previousPart?.range.endExclusive ?? 0;
		const textSincePreviousPart = fullMessage.slice(previousPartEnd, offset);
		if (textSincePreviousPart.trim() !== '') {
		consoleObservableLogger.debug(`tryToParseAgent(message=${message},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): textSincePreviousPart → ${textSincePreviousPart}`);
			return;
		}

		return new ChatRequestAgentPart(agentRange, agentEditorRange, agent);
	}

	private tryToParseVariable(message: string, offset: number, position: IPosition, parts: ReadonlyArray<IParsedChatRequestPart>, toolsByName: ReadonlyMap<string, IToolData>, toolSetsByName: ReadonlyMap<string, IToolSet>): ChatRequestToolPart | ChatRequestToolSetPart | undefined {
		const nextVariableMatch = message.match(variableReg);
		consoleObservableLogger.debug(`tryToParseVariable(message=${message},offset=${offset},position=${position},parts=${parts},toolsByName=${toolsByName},toolSetsByName=${toolSetsByName}): nextVariableMatch → ${nextVariableMatch}`);
		if (!nextVariableMatch) {
			consoleObservableLogger.debug(`>>> Entering tryToParseVariable(message=${message},offset=${offset},position=${position},parts=${parts},toolsByName=${toolsByName},toolSetsByName=${toolSetsByName})`);
			return;
		}

		const [full, name] = nextVariableMatch;
		const varRange = new OffsetRange(offset, offset + full.length);
		consoleObservableLogger.debug(`tryToParseVariable(message=${message},offset=${offset},position=${position},parts=${parts},toolsByName=${toolsByName},toolSetsByName=${toolSetsByName}): varRange → ${varRange}`);
		const varEditorRange = new Range(position.lineNumber, position.column, position.lineNumber, position.column + full.length);
		consoleObservableLogger.debug(`tryToParseVariable(message=${message},offset=${offset},position=${position},parts=${parts},toolsByName=${toolsByName},toolSetsByName=${toolSetsByName}): varEditorRange → ${varEditorRange}`);

		const tool = toolsByName.get(name);
		consoleObservableLogger.debug(`tryToParseVariable(message=${message},offset=${offset},position=${position},parts=${parts},toolsByName=${toolsByName},toolSetsByName=${toolSetsByName}): tool → ${tool}`);
		if (tool) {
			return new ChatRequestToolPart(varRange, varEditorRange, name, tool.id, tool.displayName, tool.icon);
		}

		const toolset = toolSetsByName.get(name);
		consoleObservableLogger.debug(`tryToParseVariable(message=${message},offset=${offset},position=${position},parts=${parts},toolsByName=${toolsByName},toolSetsByName=${toolSetsByName}): toolset → ${toolset}`);
		if (toolset) {
			const value = Array.from(toolset.getTools()).map(t => new ChatRequestToolPart(varRange, varEditorRange, t.toolReferenceName ?? t.displayName, t.id, t.displayName, t.icon).toVariableEntry());
			consoleObservableLogger.debug(`tryToParseVariable(message=${message},offset=${offset},position=${position},parts=${parts},toolsByName=${toolsByName},toolSetsByName=${toolSetsByName}): value → ${value}`);
			return new ChatRequestToolSetPart(varRange, varEditorRange, toolset.id, toolset.referenceName, toolset.icon, value);
		}

		return;
	}

	private tryToParseSlashCommand(remainingMessage: string, fullMessage: string, offset: number, position: IPosition, parts: ReadonlyArray<IParsedChatRequestPart>, location: ChatAgentLocation, context?: IChatParserContext): ChatRequestSlashCommandPart | ChatRequestAgentSubcommandPart | ChatRequestSlashPromptPart | undefined {
		const nextSlashMatch = remainingMessage.match(slashReg);
		consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): nextSlashMatch → ${nextSlashMatch}`);
		if (!nextSlashMatch) {
			consoleObservableLogger.debug(`>>> Entering tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context})`);
			consoleObservableLogger.debug(`<<< Exiting tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context})`);
			return;
		}

		if (parts.some(p => !(p instanceof ChatRequestAgentPart) && !(p instanceof ChatRequestTextPart && p.text.trim() === ''))) {
			// no other part than agent or non-whitespace text allowed: that also means no other slash command
			return;
		}

		// only whitespace after the last part
		const previousPart = parts.at(-1);
		consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): previousPart → ${previousPart}`);
		const previousPartEnd = previousPart?.range.endExclusive ?? 0;
		const textSincePreviousPart = fullMessage.slice(previousPartEnd, offset);
		consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): textSincePreviousPart → ${textSincePreviousPart}`);
		if (textSincePreviousPart.trim() !== '') {
			return;
		}

		const [full, command] = nextSlashMatch;
		const slashRange = new OffsetRange(offset, offset + full.length);
		consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): slashRange → ${slashRange}`);
		const slashEditorRange = new Range(position.lineNumber, position.column, position.lineNumber, position.column + full.length);
		consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): slashEditorRange → ${slashEditorRange}`);

		const usedAgent = parts.find((p): p is ChatRequestAgentPart => p instanceof ChatRequestAgentPart)?.agent ??
			consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): usedAgent → ${usedAgent}`);
			(context?.forcedAgent ? context.forcedAgent : undefined);
		if (usedAgent) {
			const subCommand = usedAgent.slashCommands.find(c => c.name === command);
			if (subCommand) {
				// Valid agent subcommand
				return new ChatRequestAgentSubcommandPart(slashRange, slashEditorRange, subCommand);
			}
		}

		const capabilities = context?.attachmentCapabilities ?? usedAgent?.capabilities;
		const slashCommands = this.slashCommandService.getCommands(location, context?.mode ?? ChatModeKind.Ask);
		consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): slashCommands → ${slashCommands}`);
		const slashCommand = slashCommands.find(c => c.command === command && matchesSessionType(c.sessionTypes, context?.sessionType));
		consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): slashCommand → ${slashCommand}`);
		// If there is no agent, we allow any slash command.
		// If there is an agent, we let
		// * silent ones go through since they are only UI-facing and don't influence chat history
		// * slash commands that support prompt attachments, since those are meant to be used in conjunction with an agent and we can assume the agent can handle them.
		if (!usedAgent || slashCommand?.silent || capabilities?.supportsPromptAttachments) {
			if (slashCommand) {
				// Valid standalone slash command
				return new ChatRequestSlashCommandPart(slashRange, slashEditorRange, slashCommand);
			} else if (!usedAgent) {
				// check for with default agent for this location
				const defaultAgent = this.agentService.getDefaultAgent(location, context?.mode);
				consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): defaultAgent → ${defaultAgent}`);
				const subCommand = defaultAgent?.slashCommands.find(c => c.name === command);
				consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): subCommand → ${subCommand}`);
				if (subCommand) {
					// Valid default agent subcommand
					return new ChatRequestAgentSubcommandPart(slashRange, slashEditorRange, subCommand);
				}
			}

			// Fallback: try `<cmd>:<sub>` if a prompt with that combined name exists.
			// Supports the space-form subcommand grammar (e.g. `/chronicle tips` resolves to
			// the `chronicle:tips` prompt) so users don't need to type the colon separator.
			// Checked before bare-command interpretation because `isValidSlashCommandName` is
			// syntactic only — bare `<cmd>` always passes, so we must commit to the longer
			// match here when the discovered prompt list contains it.
			const afterSlash = remainingMessage.slice(full.length);
			consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): afterSlash → ${afterSlash}`);
			const subMatch = afterSlash.match(/^[ \t]+([\p{L}\d_\-\.]+)/u);
			consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): subMatch → ${subMatch}`);
			if (subMatch) {
				const candidate = `${command}:${subMatch[1]}`;
				if (this.promptsService.hasPromptSlashCommand(candidate)) {
					const consumedLength = full.length + subMatch[0].length;
					const extendedRange = new OffsetRange(offset, offset + consumedLength);
					consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): extendedRange → ${extendedRange}`);
					const extendedEditorRange = new Range(position.lineNumber, position.column, position.lineNumber, position.column + consumedLength);
					consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): extendedEditorRange → ${extendedEditorRange}`);
					const displayText = remainingMessage.slice(0, consumedLength);
					consoleObservableLogger.debug(`tryToParseSlashCommand(remainingMessage=${remainingMessage},fullMessage=${fullMessage},offset=${offset},position=${position},parts=${parts},location=${location},context=${context}): displayText → ${displayText}`);
					return new ChatRequestSlashPromptPart(extendedRange, extendedEditorRange, candidate, displayText);
				}
			}

			// if there's no agent or attachments are supported, asume it is a prompt slash command
			if (this.promptsService.isValidSlashCommandName(command)) {
				return new ChatRequestSlashPromptPart(slashRange, slashEditorRange, command);
			}
		}
		return;
	}

	private tryToParseDynamicVariable(message: string, offset: number, position: IPosition, references: ReadonlyArray<IDynamicVariable>): ChatRequestDynamicVariablePart | undefined {
		const refAtThisPosition = references.find(r =>
			r.range.startLineNumber === position.lineNumber &&
			r.range.startColumn === position.column);
		if (refAtThisPosition) {
			consoleObservableLogger.debug(`>>> Entering tryToParseDynamicVariable(message=${message},offset=${offset},position=${position},references=${references})`);
			const length = refAtThisPosition.range.endColumn - refAtThisPosition.range.startColumn;
			const text = message.substring(0, length);
			consoleObservableLogger.debug(`tryToParseDynamicVariable(message=${message},offset=${offset},position=${position},references=${references}): text → ${text}`);
			const range = new OffsetRange(offset, offset + length);
			consoleObservableLogger.debug(`<<< Exiting tryToParseDynamicVariable(message=${message},offset=${offset},position=${position},references=${references})`);
			consoleObservableLogger.debug(`tryToParseDynamicVariable(message=${message},offset=${offset},position=${position},references=${references}): range → ${range}`);
			return new ChatRequestDynamicVariablePart(range, refAtThisPosition.range, text, refAtThisPosition.id, refAtThisPosition.modelDescription, refAtThisPosition.data, refAtThisPosition.fullName, refAtThisPosition.icon, refAtThisPosition.isFile, refAtThisPosition.isDirectory, refAtThisPosition._meta, refAtThisPosition.isAttachmentReference);
		}

		return;
	}
}
