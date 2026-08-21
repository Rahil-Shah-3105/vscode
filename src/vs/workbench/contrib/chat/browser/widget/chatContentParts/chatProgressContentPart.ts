consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, isHTMLElement } from '../../../../../../base/browser/dom.js';
import { IRenderedMarkdown, renderAsPlaintext } from '../../../../../../base/browser/markdownRenderer.js';
import { alert } from '../../../../../../base/browser/ui/aria/aria.js';
import { Codicon } from '../../../../../../base/common/codicons.js';
import { MarkdownString, type IMarkdownString } from '../../../../../../base/common/htmlContent.js';
import { stripIcons } from '../../../../../../base/common/iconLabels.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../../base/common/themables.js';
import { IMarkdownRenderer } from '../../../../../../platform/markdown/browser/markdownRenderer.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { localize } from '../../../../../../nls.js';
import { IChatProgressMessage, IChatTask, IChatTaskSerialized, IChatToolInvocation, IChatToolInvocationSerialized } from '../../../common/chatService/chatService.js';
import { IChatRendererContent, IChatWorkingProgress, isResponseVM } from '../../../common/model/chatViewModel.js';
import { ChatTreeItem } from '../../chat.js';
import { renderFileWidgets } from './chatInlineAnchorWidget.js';
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';
import { getToolApprovalMessage, isAskQuestionsToolInvocation } from './toolInvocationParts/chatToolPartUtilities.js';
import { IChatMarkdownAnchorService } from './chatMarkdownAnchorService.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { AccessibilityWorkbenchSettingId } from '../../../../accessibility/browser/accessibilityConfiguration.js';
import { IHoverService } from '../../../../../../platform/hover/browser/hover.js';
import { HoverStyle } from '../../../../../../base/browser/ui/hover/hover.js';
import { ILanguageModelToolsService } from '../../../common/tools/languageModelToolsService.js';
import { isEqual } from '../../../../../../base/common/resources.js';
import { buildPhrasePool, defaultThinkingMessages, maybePickFunWorkingMessage } from './chatThinkingContentPart.js';

export class ChatProgressContentPart extends Disposable implements IChatContentPart {
	public readonly domNode: HTMLElement;

	private readonly showSpinner: boolean;
	private readonly isHidden: boolean;
	private readonly renderedMessage = this._register(new MutableDisposable<IRenderedMarkdown>());
	private readonly _fileWidgetStore = this._register(new DisposableStore());
	private currentContent: IMarkdownString;

	constructor(
		progress: IChatProgressMessage | IChatTask | IChatTaskSerialized | { content: IMarkdownString },
		private readonly chatContentMarkdownRenderer: IMarkdownRenderer,
		context: IChatContentPartRenderContext,
		forceShowSpinner: boolean | undefined,
		forceShowMessage: boolean | undefined,
		icon: ThemeIcon | undefined,
		private readonly toolInvocation: IChatToolInvocation | IChatToolInvocationSerialized | undefined,
		shimmer: boolean | undefined,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IChatMarkdownAnchorService private readonly chatMarkdownAnchorService: IChatMarkdownAnchorService,
		@IConfigurationService private readonly configurationService: IConfigurationService
	) {
		super();
		this.currentContent = progress.content;

		const followingContent = context.content.slice(context.contentIndex + 1);
		this.showSpinner = forceShowSpinner ?? shouldShowSpinner(followingContent, context.element);
		this.isHidden = forceShowMessage !== true && followingContent.some(part => part.kind !== 'progressMessage');
		if (this.isHidden) {
			// Placeholder, don't show the progress message
			this.domNode = $('');
			return;
		}

		if (this.showSpinner && this.configurationService.getValue(AccessibilityWorkbenchSettingId.VerboseChatProgressUpdates)) {
			// this step is in progress, communicate it to SR users
			alert(stripIcons(renderAsPlaintext(progress.content)));
		}
		const isLoadingIcon = icon && ThemeIcon.isEqual(icon, ThemeIcon.modify(Codicon.loading, 'spin'));
		// Even if callers request shimmer, only the active (spinner-visible) progress row should animate.
		const useShimmer = (shimmer ?? (!icon || isLoadingIcon)) && this.showSpinner;
		// if we have shimmer, don't show spinner
		const codicon = useShimmer ? Codicon.check : (icon ?? (this.showSpinner ? ThemeIcon.modify(Codicon.loading, 'spin') : Codicon.check));
		const result = this.chatContentMarkdownRenderer.render(progress.content);
		result.element.classList.add('progress-step');
		renderFileWidgets(result.element, this.instantiationService, this.chatMarkdownAnchorService, this._fileWidgetStore);
		if (useShimmer) {
			syncShimmerPhase(this.applyShimmer(result.element));
		}

		const tooltip: IMarkdownString | undefined = this.createApprovalMessage();
		const progressPart = this._register(instantiationService.createInstance(ChatProgressSubPart, result.element, codicon, tooltip));
		this.domNode = progressPart.domNode;
		if (useShimmer) {
			this.domNode.classList.add('shimmer-progress');
		}
		this.renderedMessage.value = result;
	}

	/**
	 * Applies the shimmer treatment and returns the elements that actually animate, so their
	 * animation phase can be synced. A partial shimmer wraps only the leading verb in spans;
	 * otherwise the whole message paragraph shimmers.
	 */
	private applyShimmer(element: HTMLElement): readonly HTMLElement[] {
		const firstChild = element.firstElementChild;
		const messageElement = isHTMLElement(firstChild) && firstChild.tagName === 'P' ? firstChild : element;
		consoleObservableLogger.debug(`applyShimmer(element=${element}): messageElement → ${messageElement}`);
		const boundary = this.toolInvocation ? this.computeShimmerBoundary(messageElement) : -1;
		consoleObservableLogger.debug(`applyShimmer(element=${element}): boundary → ${boundary}`);
		if (boundary <= 0) {
			consoleObservableLogger.debug(`>>> Entering applyShimmer(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting applyShimmer(element=${element})`);
			return [messageElement];
		}

		element.classList.add('chat-progress-partial-shimmer');
		return this.wrapLeadingText(messageElement, boundary);
	}

	/**
	 * How many leading characters of the progress message should shimmer. Ask-question rows
	 * shimmer everything before the ` (` summary; streaming rows shimmer only the stable leading
	 * verb so moving parts (line counts, file names) stay still. Non-positive skips partial shimmer.
	 */
	private computeShimmerBoundary(messageElement: HTMLElement): number {
		if (isAskQuestionsToolInvocation(this.toolInvocation!)) {
			consoleObservableLogger.debug(`>>> Entering computeShimmerBoundary(messageElement=${messageElement})`);
			consoleObservableLogger.debug(`<<< Exiting computeShimmerBoundary(messageElement=${messageElement})`);
			return messageElement.textContent?.indexOf(' (') ?? -1;
		}
		if (IChatToolInvocation.isStreaming(this.toolInvocation!)) {
			return leadingStableTextLength(messageElement);
		}
		return -1;
	}

	private wrapLeadingText(element: HTMLElement, length: number): HTMLElement[] {
		const spans: HTMLElement[] = [];
		let remaining = length;
		const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		while (remaining > 0) {
			consoleObservableLogger.debug(`>>> Entering wrapLeadingText(element=${element},length=${length})`);
			const node = walker.nextNode();
			if (!node) {
				consoleObservableLogger.debug(`wrapLeadingText(element=${element},length=${length}): node → ${node}`);
				return spans;
			}

			const text = node.nodeValue ?? '';
			consoleObservableLogger.debug(`wrapLeadingText(element=${element},length=${length}): text → ${text}`);
			if (!text) {
				continue;
			}

			const shimmerText = text.slice(0, remaining);
			consoleObservableLogger.debug(`wrapLeadingText(element=${element},length=${length}): shimmerText → ${shimmerText}`);
			const suffixText = text.slice(remaining);
			consoleObservableLogger.debug(`wrapLeadingText(element=${element},length=${length}): suffixText → ${suffixText}`);
			const span = $<HTMLSpanElement>('span');
			consoleObservableLogger.debug(`wrapLeadingText(element=${element},length=${length}): span → ${span}`);
			span.classList.add('chat-progress-shimmer-text');
			span.textContent = shimmerText;
			consoleObservableLogger.debug(`wrapLeadingText(element=${element},length=${length}): span.textContent → ${span.textContent}`);
			node.parentNode?.insertBefore(span, node);
			if (suffixText) {
				node.nodeValue = suffixText;
			} else {
				node.parentNode?.removeChild(node);
			}
			spans.push(span);
			remaining -= shimmerText.length;
		}
		return spans;
	}

	updateMessage(content: IMarkdownString): void {
		if (this.isHidden) {
			consoleObservableLogger.debug(`>>> Entering updateMessage(content=${content})`);
			consoleObservableLogger.debug(`<<< Exiting updateMessage(content=${content})`);
			return;
		}

		// Render the new message
		const result = this._register(this.chatContentMarkdownRenderer.render(content));
		consoleObservableLogger.debug(`updateMessage(content=${content}): result → ${result}`);
		result.element.classList.add('progress-step');
		this._fileWidgetStore.clear();
		renderFileWidgets(result.element, this.instantiationService, this.chatMarkdownAnchorService, this._fileWidgetStore);

		// Replace the old message container with the new one
		if (this.renderedMessage.value) {
			this.renderedMessage.value.element.replaceWith(result.element);
		} else {
			this.domNode.appendChild(result.element);
		}

		this.renderedMessage.value = result;
	}

	hasSameContent(other: IChatRendererContent, followingContent: IChatRendererContent[], element: ChatTreeItem): boolean {
		// Progress parts render render until some other content shows up, then they hide.
		// When some other content shows up, need to signal to be rerendered as hidden.
		if (followingContent.some(part => part.kind !== 'progressMessage') && !this.isHidden) {
			consoleObservableLogger.debug(`>>> Entering hasSameContent(other=${other},followingContent=${followingContent},element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting hasSameContent(other=${other},followingContent=${followingContent},element=${element})`);
			return false;
		}

		// Needs rerender when spinner state changes
		const showSpinner = shouldShowSpinner(followingContent, element);

		// Needs rerender when content changes
		if (other.kind === 'progressMessage' && other.content.value !== this.currentContent.value) {
			return false;
		}

		return other.kind === 'progressMessage' && this.showSpinner === showSpinner;
	}

	private createApprovalMessage(): IMarkdownString | undefined {
		consoleObservableLogger.debug('>>> Entering createApprovalMessage()');
		consoleObservableLogger.debug('<<< Exiting createApprovalMessage()');
		return this.toolInvocation && getToolApprovalMessage(this.toolInvocation);
	}
}

function shouldShowSpinner(followingContent: IChatRendererContent[], element: ChatTreeItem): boolean {
	consoleObservableLogger.debug(`>>> Entering shouldShowSpinner(followingContent=${followingContent},element=${element})`);
	consoleObservableLogger.debug(`<<< Exiting shouldShowSpinner(followingContent=${followingContent},element=${element})`);
	return isResponseVM(element) && !element.isComplete && followingContent.length === 0;
}

/**
 * Length of the leading, non-moving portion of a streaming progress message — the verb before
 * the first digit, `(`, or inline element (e.g. a file anchor). Trailing whitespace is excluded
 * so the shimmer ends on the word rather than the gap before the static suffix.
 */
function leadingStableTextLength(messageElement: HTMLElement): number {
	const fullText = messageElement.textContent ?? '';
	consoleObservableLogger.debug(`leadingStableTextLength(messageElement=${messageElement}): fullText → ${fullText}`);
	let length = 0;
	for (const node of messageElement.childNodes) {
		consoleObservableLogger.debug(`>>> Entering leadingStableTextLength(messageElement=${messageElement})`);
		if (node.nodeType === Node.TEXT_NODE) {
			const nodeText = node.nodeValue ?? '';
			const movingPart = /[(\d]/.exec(nodeText);
			if (movingPart) {
				length += movingPart.index;
				break;
			}
			length += nodeText.length;
		} else {
			break;
		}
	}
	while (length > 0 && /\s/.test(fullText[length - 1])) {
		length--;
	}
	return length;
}

const SHIMMER_ANIMATION_DURATION_MS = 2000;
const shimmerEpochMs = Date.now();

/**
 * Aligns freshly-rendered shimmer elements to a shared timeline via a negative `animation-delay`.
 * Streaming progress recreates its DOM on every update, which would otherwise restart the CSS
 * animation from 0% and make the sweep appear frozen; a phase offset keeps it continuous.
 */
function syncShimmerPhase(animatedElements: readonly HTMLElement[]): void {
	const animationDelay = `-${(Date.now() - shimmerEpochMs) % SHIMMER_ANIMATION_DURATION_MS}ms`;
	consoleObservableLogger.debug(`syncShimmerPhase(animatedElements=${animatedElements}): animationDelay → ${animationDelay}`);
	for (const element of animatedElements) {
		consoleObservableLogger.debug(`>>> Entering syncShimmerPhase(animatedElements=${animatedElements})`);
		element.style.animationDelay = animationDelay;
		consoleObservableLogger.debug(`<<< Exiting syncShimmerPhase(animatedElements=${animatedElements})`);
	}
}

export class ChatProgressSubPart extends Disposable {
	public readonly domNode: HTMLElement;

	constructor(
		messageElement: HTMLElement,
		icon: ThemeIcon,
		tooltip: IMarkdownString | string | undefined,
		@IHoverService hoverService: IHoverService,
	) {
		super();

		this.domNode = $('.progress-container');
		const iconElement = $('div');
		iconElement.classList.add(...ThemeIcon.asClassNameArray(icon));
		if (tooltip) {
			this._register(hoverService.setupDelayedHover(iconElement, {
				content: tooltip,
				style: HoverStyle.Pointer,
			}));
			this._register(hoverService.setupDelayedHover(messageElement, {
				content: tooltip,
				style: HoverStyle.Pointer,
			}));
		}
		append(this.domNode, iconElement);

		messageElement.classList.add('progress-step');
		append(this.domNode, messageElement);
	}
}

/**
 * Picks a working-progress label, debounced per response so rapid
 * re-instantiations during streaming reuse the previous label instead of
 * flickering. Each response gets its own dwell window keyed by
 * `element.id`; stale entries are pruned opportunistically on each call.
 */
const WORKING_LABEL_MIN_DWELL_MS = 1200;
const lastPickedWorkingLabelByElement = new Map<string, { label: string; pickedAt: number }>();

function pickWorkingLabel(elementId: string, configurationService: IConfigurationService): string {
	const now = Date.now();
	consoleObservableLogger.debug(`pickWorkingLabel(elementId=${elementId},configurationService=${configurationService}): now → ${now}`);

	// Prune entries older than the dwell window. The map only holds entries
	// for actively-streaming responses, so this stays small.
	for (const [id, entry] of lastPickedWorkingLabelByElement) {
		consoleObservableLogger.debug(`>>> Entering pickWorkingLabel(elementId=${elementId},configurationService=${configurationService})`);
		if (now - entry.pickedAt >= WORKING_LABEL_MIN_DWELL_MS) {
			lastPickedWorkingLabelByElement.delete(id);
		consoleObservableLogger.debug(`<<< Exiting pickWorkingLabel(elementId=${elementId},configurationService=${configurationService})`);
		}
	}

	const existing = lastPickedWorkingLabelByElement.get(elementId);
	consoleObservableLogger.debug(`pickWorkingLabel(elementId=${elementId},configurationService=${configurationService}): existing → ${existing}`);
	if (existing && now - existing.pickedAt < WORKING_LABEL_MIN_DWELL_MS) {
		existing.pickedAt = now;
		consoleObservableLogger.debug(`pickWorkingLabel(elementId=${elementId},configurationService=${configurationService}): existing.pickedAt → ${existing.pickedAt}`);
		return existing.label;
	}

	const fun = maybePickFunWorkingMessage(configurationService);
	consoleObservableLogger.debug(`pickWorkingLabel(elementId=${elementId},configurationService=${configurationService}): fun → ${fun}`);
	const label = fun ?? (() => {
		const pool = buildPhrasePool(defaultThinkingMessages, configurationService);
		consoleObservableLogger.debug(`pickWorkingLabel(elementId=${elementId},configurationService=${configurationService}): pool → ${pool}`);
		return pool[Math.floor(Math.random() * pool.length)];
	})();
	lastPickedWorkingLabelByElement.set(elementId, { label, pickedAt: now });
	consoleObservableLogger.debug(`pickWorkingLabel(elementId=${elementId},configurationService=${configurationService}): label → ${label}`);
	return label;
}

export class ChatWorkingProgressContentPart extends ChatProgressContentPart implements IChatContentPart {
	private explicitContent: IMarkdownString | undefined;

	constructor(
		workingProgress: IChatWorkingProgress,
		chatContentMarkdownRenderer: IMarkdownRenderer,
		context: IChatContentPartRenderContext,
		@IInstantiationService instantiationService: IInstantiationService,
		@IChatMarkdownAnchorService chatMarkdownAnchorService: IChatMarkdownAnchorService,
		@IConfigurationService configurationService: IConfigurationService,
		@ILanguageModelToolsService languageModelToolsService: ILanguageModelToolsService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(workingProgress=${workingProgress},chatContentMarkdownRenderer=${chatContentMarkdownRenderer},context=${context},instantiationService=${instantiationService},chatMarkdownAnchorService=${chatMarkdownAnchorService},configurationService=${configurationService},languageModelToolsService=${languageModelToolsService})`);
		const explicitContent = workingProgress.content;
		const progressMessage: IChatProgressMessage = {
			kind: 'progressMessage',
			content: explicitContent ?? new MarkdownString().appendText(pickWorkingLabel(context.element.id, configurationService))
		};
		super(progressMessage, chatContentMarkdownRenderer, context, undefined, undefined, undefined, undefined, true, instantiationService, chatMarkdownAnchorService, configurationService);
		this.explicitContent = explicitContent;

		consoleObservableLogger.debug(`constructor(workingProgress=${workingProgress},chatContentMarkdownRenderer=${chatContentMarkdownRenderer},context=${context},instantiationService=${instantiationService},chatMarkdownAnchorService=${chatMarkdownAnchorService},configurationService=${configurationService},languageModelToolsService=${languageModelToolsService}): this.explicitContent → ${this.explicitContent}`);
		this._register(languageModelToolsService.onDidPrepareToolCallBecomeUnresponsive(e => {
			if (isEqual(context.element.sessionResource, e.sessionResource)) {
				this.updateMessage(new MarkdownString(localize('toolCallUnresponsive', "Waiting for tool '{0}' to respond...", e.toolData.displayName)));
				consoleObservableLogger.debug(`<<< Exiting constructor(workingProgress=${workingProgress},chatContentMarkdownRenderer=${chatContentMarkdownRenderer},context=${context},instantiationService=${instantiationService},chatMarkdownAnchorService=${chatMarkdownAnchorService},configurationService=${configurationService},languageModelToolsService=${languageModelToolsService})`);
			}
		}));
	}

	updateWorkingContent(content: IMarkdownString): void {
		consoleObservableLogger.debug(`>>> Entering updateWorkingContent(content=${content})`);
		this.explicitContent = content;
		this.updateMessage(content);
		consoleObservableLogger.debug(`updateWorkingContent(content=${content}): this.explicitContent → ${this.explicitContent}`);
	}

	override hasSameContent(other: IChatRendererContent, followingContent: IChatRendererContent[], element: ChatTreeItem): boolean {
		return other.kind === 'working' && other.content?.value === this.explicitContent?.value;
	}
}
