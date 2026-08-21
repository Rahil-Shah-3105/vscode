/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Button } from '../../../../../../base/browser/ui/button/button.js';
import { getDefaultHoverDelegate } from '../../../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import { toErrorMessage } from '../../../../../../base/common/errorMessage.js';
import { Lazy } from '../../../../../../base/common/lazy.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../../base/common/uri.js';
import { ICommandService } from '../../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { ILinkPresentationService } from '../../../../../../platform/dataChannel/common/dataChannel.js';
import { AGENT_HOST_SESSION_LINK_SCHEME } from '../../../../../../platform/agentHost/common/openSessionLink.js';
import { IHoverService } from '../../../../../../platform/hover/browser/hover.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../../../platform/keybinding/common/keybinding.js';
import { ILabelService } from '../../../../../../platform/label/common/label.js';
import { ILogService } from '../../../../../../platform/log/common/log.js';
import { asCssVariable } from '../../../../../../platform/theme/common/colorUtils.js';
import { contentRefUrl } from '../../../common/widget/annotations.js';
import { getFullyQualifiedId, IChatAgentCommand, IChatAgentData, IChatAgentNameService, IChatAgentService } from '../../../common/participants/chatAgents.js';
import { chatSlashCommandBackground, chatSlashCommandForeground } from '../../../common/widget/chatColors.js';
import { chatAgentLeader, ChatRequestAgentPart, ChatRequestAgentSubcommandPart, ChatRequestDynamicVariablePart, ChatRequestSlashCommandPart, ChatRequestSlashPromptPart, ChatRequestTextPart, ChatRequestToolPart, chatSubcommandLeader, IParsedChatRequest, IParsedChatRequestPart } from '../../../common/requestParser/chatParserTypes.js';
import { IChatMarkdownContent, IChatService } from '../../../common/chatService/chatService.js';
import { ChatConfiguration } from '../../../common/constants.js';
import { ILanguageModelToolsService } from '../../../common/tools/languageModelToolsService.js';
import { IChatWidgetService } from '../../chat.js';
import { ChatAgentHover, getChatAgentHoverOptions } from '../chatAgentHover.js';
import { IChatMarkdownAnchorService } from './chatMarkdownAnchorService.js';
import { InlineAnchorWidget } from './chatInlineAnchorWidget.js';
import { ChatRichLinkDecorator } from './chatRichLink.js';

/** For rendering slash commands, variables */
const decorationRefUrl = `http://_vscodedecoration_`;

/** For rendering agent decorations with hover */
const agentRefUrl = `http://_chatagent_`;

/** For rendering agent decorations with hover */
const agentSlashRefUrl = `http://_chatslash_`;

export function agentToMarkdown(agent: IChatAgentData, sessionResource: URI, isClickable: boolean, accessor: ServicesAccessor): string {
	const chatAgentNameService = accessor.get(IChatAgentNameService);
	consoleObservableLogger.debug(`agentToMarkdown(agent=${agent},sessionResource=${sessionResource},isClickable=${isClickable},accessor=${accessor}): chatAgentNameService → ${chatAgentNameService}`);
	const chatAgentService = accessor.get(IChatAgentService);
	consoleObservableLogger.debug(`agentToMarkdown(agent=${agent},sessionResource=${sessionResource},isClickable=${isClickable},accessor=${accessor}): chatAgentService → ${chatAgentService}`);

	const isAllowed = chatAgentNameService.getAgentNameRestriction(agent);
	consoleObservableLogger.debug(`agentToMarkdown(agent=${agent},sessionResource=${sessionResource},isClickable=${isClickable},accessor=${accessor}): isAllowed → ${isAllowed}`);
	let name = `${isAllowed ? agent.name : getFullyQualifiedId(agent)}`;
	consoleObservableLogger.debug(`agentToMarkdown(agent=${agent},sessionResource=${sessionResource},isClickable=${isClickable},accessor=${accessor}): name → ${name}`);
	const isDupe = isAllowed && chatAgentService.agentHasDupeName(agent.id);
	consoleObservableLogger.debug(`agentToMarkdown(agent=${agent},sessionResource=${sessionResource},isClickable=${isClickable},accessor=${accessor}): isDupe → ${isDupe}`);
	if (isDupe) {
		consoleObservableLogger.debug(`>>> Entering agentToMarkdown(agent=${agent},sessionResource=${sessionResource},isClickable=${isClickable},accessor=${accessor})`);
		consoleObservableLogger.debug(`<<< Exiting agentToMarkdown(agent=${agent},sessionResource=${sessionResource},isClickable=${isClickable},accessor=${accessor})`);
		name += ` (${agent.publisherDisplayName})`;
	}

	const args: IAgentWidgetArgs = { agentId: agent.id, sessionResource, name, isClickable };
	return `[${agent.name}](${agentRefUrl}?${encodeURIComponent(JSON.stringify(args))})`;
}

interface IAgentWidgetArgs {
	sessionResource: URI;
	agentId: string;
	name: string;
	isClickable?: boolean;
}

export function agentSlashCommandToMarkdown(agent: IChatAgentData, command: IChatAgentCommand, sessionResource: URI): string {
	consoleObservableLogger.debug(`>>> Entering agentSlashCommandToMarkdown(agent=${agent},command=${command},sessionResource=${sessionResource})`);
	const text = `${chatSubcommandLeader}${command.name}`;
	const args: ISlashCommandWidgetArgs = { agentId: agent.id, command: command.name, sessionResource };
	consoleObservableLogger.debug(`<<< Exiting agentSlashCommandToMarkdown(agent=${agent},command=${command},sessionResource=${sessionResource})`);
	return `[${text}](${agentSlashRefUrl}?${encodeURIComponent(JSON.stringify(args))})`;
}

interface ISlashCommandWidgetArgs {
	agentId: string;
	command: string;
	sessionResource: URI;
}

export interface IDecorationWidgetArgs {
	title?: string;
}

export class ChatMarkdownDecorationsRenderer extends Disposable {
	private readonly richLinkDecorator: Lazy<ChatRichLinkDecorator>;

	constructor(
		@IKeybindingService private readonly keybindingService: IKeybindingService,
		@ILogService private readonly logService: ILogService,
		@IChatAgentService private readonly chatAgentService: IChatAgentService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IHoverService private readonly hoverService: IHoverService,
		@IChatService private readonly chatService: IChatService,
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
		@ICommandService private readonly commandService: ICommandService,
		@ILabelService private readonly labelService: ILabelService,
		@ILanguageModelToolsService private readonly toolsService: ILanguageModelToolsService,
		@IChatMarkdownAnchorService private readonly chatMarkdownAnchorService: IChatMarkdownAnchorService,
		@ILinkPresentationService linkPresentationService: ILinkPresentationService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(keybindingService=${keybindingService},logService=${logService},chatAgentService=${chatAgentService},instantiationService=${instantiationService},hoverService=${hoverService},chatService=${chatService},chatWidgetService=${chatWidgetService},commandService=${commandService},labelService=${labelService},toolsService=${toolsService},chatMarkdownAnchorService=${chatMarkdownAnchorService},linkPresentationService=${linkPresentationService},configurationService=${configurationService})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(keybindingService=${keybindingService},logService=${logService},chatAgentService=${chatAgentService},instantiationService=${instantiationService},hoverService=${hoverService},chatService=${chatService},chatWidgetService=${chatWidgetService},commandService=${commandService},labelService=${labelService},toolsService=${toolsService},chatMarkdownAnchorService=${chatMarkdownAnchorService},linkPresentationService=${linkPresentationService},configurationService=${configurationService})`);
		this.richLinkDecorator = new Lazy(() => this._register(new ChatRichLinkDecorator(linkPresentationService, hoverService)));
	}

	convertParsedRequestToMarkdown(sessionResource: URI, parsedRequest: IParsedChatRequest): string {
		let result = '';
		for (const part of parsedRequest.parts) {
			consoleObservableLogger.debug(`>>> Entering convertParsedRequestToMarkdown(sessionResource=${sessionResource},parsedRequest=${parsedRequest})`);
			if (part instanceof ChatRequestTextPart) {
				result += part.text;
			} else if (part instanceof ChatRequestAgentPart) {
				result += this.instantiationService.invokeFunction(accessor => agentToMarkdown(part.agent, sessionResource, false, accessor));
			} else {
				result += this.genericDecorationToMarkdown(part);
			consoleObservableLogger.debug(`<<< Exiting convertParsedRequestToMarkdown(sessionResource=${sessionResource},parsedRequest=${parsedRequest})`);
			}
		}

		return result;
	}

	private genericDecorationToMarkdown(part: IParsedChatRequestPart): string {
		consoleObservableLogger.debug(`>>> Entering genericDecorationToMarkdown(part=${part})`);
		const uri = part instanceof ChatRequestDynamicVariablePart && part.data instanceof URI ?
			part.data :
			undefined;
		const title = uri ? this.labelService.getUriLabel(uri, { relative: true }) :
			consoleObservableLogger.debug(`genericDecorationToMarkdown(part=${part}): title → ${title}`);
			part instanceof ChatRequestSlashCommandPart ? part.slashCommand.detail :
				part instanceof ChatRequestAgentSubcommandPart ? part.command.description :
					part instanceof ChatRequestSlashPromptPart ? part.name :
						part instanceof ChatRequestToolPart ? (this.toolsService.getTool(part.toolId)?.userDescription) :
							'';

		const args: IDecorationWidgetArgs = { title };
		const text = part.text;
		consoleObservableLogger.debug(`<<< Exiting genericDecorationToMarkdown(part=${part})`);
		return `[${text}](${decorationRefUrl}?${encodeURIComponent(JSON.stringify(args))})`;
	}

	walkTreeAndAnnotateReferenceLinks(content: IChatMarkdownContent, element: HTMLElement): IDisposable {
		const store = new DisposableStore();
		consoleObservableLogger.debug(`walkTreeAndAnnotateReferenceLinks(content=${content},element=${element}): store → ${store}`);
		const richLinksEnabled = this.configurationService.getValue<boolean>(ChatConfiguration.RichLinks);
		consoleObservableLogger.debug(`walkTreeAndAnnotateReferenceLinks(content=${content},element=${element}): richLinksEnabled → ${richLinksEnabled}`);
		// eslint-disable-next-line no-restricted-syntax
		element.querySelectorAll('a').forEach(a => {
			consoleObservableLogger.debug(`>>> Entering walkTreeAndAnnotateReferenceLinks(content=${content},element=${element})`);
			const href = a.getAttribute('data-href');
			if (href) {
				if (href.startsWith(agentRefUrl)) {
					let args: IAgentWidgetArgs | undefined;
					try {
						args = JSON.parse(decodeURIComponent(href.slice(agentRefUrl.length + 1)));
					} catch (e) {
						consoleObservableLogger.error(`Exception in walkTreeAndAnnotateReferenceLinks(content=${content},element=${element}): ${(e as Error).message}`, e);
						this.logService.error('Invalid chat widget render data JSON', toErrorMessage(e));
					}

					if (args) {
						a.replaceWith(this.renderAgentWidget(args, store));
					}
				} else if (href.startsWith(agentSlashRefUrl)) {
					let args: ISlashCommandWidgetArgs | undefined;
					try {
						args = JSON.parse(decodeURIComponent(href.slice(agentRefUrl.length + 1)));
					} catch (e) {
						this.logService.error('Invalid chat slash command render data JSON', toErrorMessage(e));
					}

					if (args) {
						a.replaceWith(this.renderSlashCommandWidget(a.textContent!, args, store));
					}
				} else if (href.startsWith(decorationRefUrl)) {
					let args: IDecorationWidgetArgs | undefined;
					try {
						args = JSON.parse(decodeURIComponent(href.slice(decorationRefUrl.length + 1)));
					} catch (e) { }

					a.replaceWith(this.renderResourceWidget(a.textContent!, args, store));
				} else if (href.startsWith(contentRefUrl)) {
					this.renderFileWidget(content, href, a, store);
				} else if (href.startsWith('command:')) {
					this.injectKeybindingHint(a, href, this.keybindingService);
				} else if (richLinksEnabled || href.toLowerCase().startsWith(`${AGENT_HOST_SESSION_LINK_SCHEME}:`)) {
					this.richLinkDecorator.value.decorate(a, href, store);
				}
			consoleObservableLogger.debug(`<<< Exiting walkTreeAndAnnotateReferenceLinks(content=${content},element=${element})`);
			}
		});

		return store;
	}

	private renderAgentWidget(args: IAgentWidgetArgs, store: DisposableStore): HTMLElement {
		const nameWithLeader = `${chatAgentLeader}${args.name}`;
		let container: HTMLElement;
		if (args.isClickable) {
			consoleObservableLogger.debug(`>>> Entering renderAgentWidget(args=${args},store=${store})`);
			container = dom.$('span.chat-agent-widget');
			const button = store.add(new Button(container, {
				buttonBackground: asCssVariable(chatSlashCommandBackground),
				buttonForeground: asCssVariable(chatSlashCommandForeground),
				buttonHoverBackground: undefined
			}));
			button.label = nameWithLeader;
			consoleObservableLogger.debug(`renderAgentWidget(args=${args},store=${store}): button → ${button}`);
			consoleObservableLogger.debug(`renderAgentWidget(args=${args},store=${store}): button.label → ${button.label}`);
			store.add(button.onDidClick(() => {
				const agent = this.chatAgentService.getAgent(args.agentId);
				const widget = this.chatWidgetService.getWidgetBySessionResource(args.sessionResource) || this.chatWidgetService.lastFocusedWidget;
				consoleObservableLogger.debug(`renderAgentWidget(args=${args},store=${store}): widget → ${widget}`);
				if (!widget || !agent) {
					return;
				}

				this.chatService.sendRequest(widget.viewModel!.sessionResource, agent.metadata.sampleRequest ?? '',
					{
						location: widget.location,
						agentId: agent.id,
						...widget.getSelectedModelRequestOptions(),
						modeInfo: widget.input.currentModeInfo
					});
			consoleObservableLogger.debug(`<<< Exiting renderAgentWidget(args=${args},store=${store})`);
			}));
		} else {
			container = this.renderResourceWidget(nameWithLeader, undefined, store);
		}

		const agent = this.chatAgentService.getAgent(args.agentId);
		consoleObservableLogger.debug(`renderAgentWidget(args=${args},store=${store}): agent → ${agent}`);
		const hover: Lazy<ChatAgentHover> = new Lazy(() => store.add(this.instantiationService.createInstance(ChatAgentHover)));
		store.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), container, () => {
			hover.value.setAgent(args.agentId);
			return hover.value.domNode;
		}, agent && getChatAgentHoverOptions(() => agent, this.commandService)));
		return container;
	}

	private renderSlashCommandWidget(name: string, args: ISlashCommandWidgetArgs, store: DisposableStore): HTMLElement {
		const container = dom.$('span.chat-agent-widget.chat-command-widget');
		consoleObservableLogger.debug(`renderSlashCommandWidget(name=${name},args=${args},store=${store}): container → ${container}`);
		const agent = this.chatAgentService.getAgent(args.agentId);
		const button = store.add(new Button(container, {
			buttonBackground: asCssVariable(chatSlashCommandBackground),
			buttonForeground: asCssVariable(chatSlashCommandForeground),
			buttonHoverBackground: undefined
		}));
		button.label = name;
		consoleObservableLogger.debug(`renderSlashCommandWidget(name=${name},args=${args},store=${store}): agent → ${agent}`);
		consoleObservableLogger.debug(`renderSlashCommandWidget(name=${name},args=${args},store=${store}): button → ${button}`);
		store.add(button.onDidClick(() => {
			consoleObservableLogger.debug(`>>> Entering renderSlashCommandWidget(name=${name},args=${args},store=${store})`);
			const widget = this.chatWidgetService.getWidgetBySessionResource(args.sessionResource) || this.chatWidgetService.lastFocusedWidget;
			if (!widget || !agent) {
				consoleObservableLogger.debug(`renderSlashCommandWidget(name=${name},args=${args},store=${store}): widget → ${widget}`);
				return;
			}

			const command = agent.slashCommands.find(c => c.name === args.command);
			this.chatService.sendRequest(widget.viewModel!.sessionResource, command?.sampleRequest ?? '', {
				location: widget.location,
				agentId: agent.id,
				slashCommand: args.command,
				...widget.getSelectedModelRequestOptions(),
				modeInfo: widget.input.currentModeInfo
			});
		}));

		return container;
	}

	private renderFileWidget(content: IChatMarkdownContent, href: string, a: HTMLAnchorElement, store: DisposableStore): void {
		// TODO this can be a nicer FileLabel widget with an icon. Do a simple link for now.
		const fullUri = URI.parse(href);
		consoleObservableLogger.debug(`renderFileWidget(content=${content},href=${href},a=${a},store=${store}): fullUri → ${fullUri}`);

		const data = content.inlineReferences?.[fullUri.path.slice(1)];
		consoleObservableLogger.debug(`renderFileWidget(content=${content},href=${href},a=${a},store=${store}): data → ${data}`);
		if (!data) {
			consoleObservableLogger.debug(`>>> Entering renderFileWidget(content=${content},href=${href},a=${a},store=${store})`);
			this.logService.error('Invalid chat widget render data JSON');
			return;
		}

		const inlineAnchor = store.add(this.instantiationService.createInstance(InlineAnchorWidget, a, data, undefined, undefined));
		store.add(this.chatMarkdownAnchorService.register(inlineAnchor));
		consoleObservableLogger.debug(`renderFileWidget(content=${content},href=${href},a=${a},store=${store}): inlineAnchor → ${inlineAnchor}`);
	}

	private renderResourceWidget(name: string, args: IDecorationWidgetArgs | undefined, store: DisposableStore): HTMLElement {
		const container = dom.$('span.chat-resource-widget');
		consoleObservableLogger.debug(`renderResourceWidget(name=${name},args=${args},store=${store}): container → ${container}`);
		const alias = dom.$('span', undefined, name);
		consoleObservableLogger.debug(`renderResourceWidget(name=${name},args=${args},store=${store}): alias → ${alias}`);
		if (args?.title) {
			consoleObservableLogger.debug(`>>> Entering renderResourceWidget(name=${name},args=${args},store=${store})`);
			consoleObservableLogger.debug(`<<< Exiting renderResourceWidget(name=${name},args=${args},store=${store})`);
			store.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), container, args.title));
		}

		container.appendChild(alias);
		return container;
	}

	private injectKeybindingHint(a: HTMLAnchorElement, href: string, keybindingService: IKeybindingService): void {
		consoleObservableLogger.debug(`>>> Entering injectKeybindingHint(a=${a},href=${href},keybindingService=${keybindingService})`);
		const command = href.match(/command:([^\)]+)/)?.[1];
		consoleObservableLogger.debug(`injectKeybindingHint(a=${a},href=${href},keybindingService=${keybindingService}): command → ${command}`);
		if (command) {
			consoleObservableLogger.debug(`<<< Exiting injectKeybindingHint(a=${a},href=${href},keybindingService=${keybindingService})`);
			a.textContent = keybindingService.appendKeybinding(a.textContent || '', command);
		}
	}
}
