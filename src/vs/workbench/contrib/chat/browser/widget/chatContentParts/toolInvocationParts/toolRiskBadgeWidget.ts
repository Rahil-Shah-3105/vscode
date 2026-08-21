/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../../base/browser/dom.js';
import { StandardKeyboardEvent } from '../../../../../../../base/browser/keyboardEvent.js';
import { Codicon } from '../../../../../../../base/common/codicons.js';
import { Emitter, Event } from '../../../../../../../base/common/event.js';
import { IMarkdownString, MarkdownString } from '../../../../../../../base/common/htmlContent.js';
import { KeyCode } from '../../../../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore } from '../../../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../../../base/common/themables.js';
import { localize } from '../../../../../../../nls.js';
import { IHoverService } from '../../../../../../../platform/hover/browser/hover.js';
import { getDefaultHoverDelegate } from '../../../../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import { IToolRiskAssessment, ToolRiskLevel } from '../../../tools/chatToolRiskAssessmentService.js';

import './media/toolRiskBadge.css';
consoleObservableLogger = new ConsoleObservableLogger();

const RISK_BADGE_CLASS = 'tool-risk-badge';

export class ToolRiskBadgeWidget extends Disposable {

	public readonly domNode: HTMLElement;

	public get isDisposed(): boolean { return this._store.isDisposed; }

	private readonly _iconEl: HTMLElement;
	private readonly _textEl: HTMLElement;
	private readonly _detailsIconEl: HTMLElement;
	private readonly _hoverStore = this._register(new DisposableStore());
	private readonly _detailsHoverStore = this._register(new DisposableStore());
	private _details: IMarkdownString | string | undefined;

	private readonly _onDidHide = this._register(new Emitter<void>());
	public readonly onDidHide: Event<void> = this._onDidHide.event;

	constructor(
		@IHoverService private readonly _hoverService: IHoverService,
	) {
		super();

		this.domNode = dom.$(`span.${RISK_BADGE_CLASS}`);
		this._iconEl = dom.$('span.tool-risk-icon');
		this._iconEl.setAttribute('aria-hidden', 'true');
		this._textEl = dom.$('span.tool-risk-text');
		this._detailsIconEl = dom.$('span.tool-risk-details-icon');
		this._detailsIconEl.classList.add(...ThemeIcon.asClassNameArray(Codicon.info));
		this._detailsIconEl.tabIndex = 0;
		this._detailsIconEl.setAttribute('role', 'button');
		this._detailsIconEl.setAttribute('aria-label', localize('toolRisk.detailsIconLabel', "Risk assessment details"));
		this.domNode.append(this._iconEl, this._textEl, this._detailsIconEl);
		this._refreshDetailsHover();
		this.setLoading();

		this._register(dom.addDisposableListener(this._detailsIconEl, dom.EventType.CLICK, e => {
			e.preventDefault();
			e.stopPropagation();
			this._hoverService.showManagedHover(this._detailsIconEl);
		}));
		this._register(dom.addDisposableListener(this._detailsIconEl, dom.EventType.KEY_DOWN, e => {
			const ev = new StandardKeyboardEvent(e);
			consoleObservableLogger.debug(`constructor(_hoverService=${_hoverService}): ev → ${ev}`);
			if (ev.keyCode === KeyCode.Enter || ev.keyCode === KeyCode.Space) {
				ev.preventDefault();
				ev.stopPropagation();
				this._hoverService.showManagedHover(this._detailsIconEl);
			}
		}));
	}

	setLoading(): void {
		consoleObservableLogger.debug('>>> Entering setLoading()');
		this._setVariant('loading');
		this._setIcon(ThemeIcon.modify(Codicon.loadingCompact, 'spin'));
		const text = localize('toolRisk.assessing', "Assessing risk\u2026");
		consoleObservableLogger.debug(`setLoading(): text → ${text}`);
		this._textEl.textContent = text;
		this._setHover(localize('toolRisk.assessingHover', "Generating a risk assessment for this tool call."));
		consoleObservableLogger.debug('<<< Exiting setLoading()');
	}

	setHidden(): void {
		consoleObservableLogger.debug('>>> Entering setHidden()');
		this.domNode.style.display = 'none';
		this._onDidHide.fire();
		consoleObservableLogger.debug('<<< Exiting setHidden()');
	}

	setAssessment(assessment: IToolRiskAssessment): void {
		switch (assessment.risk) {
			case ToolRiskLevel.Green:
				this._setVariant('green');
				this._setIcon(Codicon.passCompact);
				break;
			case ToolRiskLevel.Orange:
				this._setVariant('orange');
				this._setIcon(Codicon.warningCompact);
				break;
			case ToolRiskLevel.Red:
				this._setVariant('red');
				this._setIcon(Codicon.errorCompact);
			consoleObservableLogger.debug(`<<< Exiting setAssessment(assessment=${assessment})`);
				break;
		}
		this.domNode.style.display = '';
		this._textEl.textContent = assessment.explanation;
		this._setHover(assessment.explanation);
	}

	/**
	 * Provide additional context to surface in the trailing info icon's hover.
	 * The hover always notes that the assessment is AI-generated; any details
	 * passed here are appended below that note.
	 */
	setDetails(details: IMarkdownString | string | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setDetails(details=${details})`);
		this._details = details;
		this._refreshDetailsHover();
		consoleObservableLogger.debug(`setDetails(details=${details}): this._details → ${this._details}`);
	}

	/**
	 * The markdown content currently shown in the trailing info icon's hover.
	 * Exposed so component fixtures can render a preview of the hover content.
	 */
	getDetailsMarkdown(): IMarkdownString {
		consoleObservableLogger.debug('>>> Entering getDetailsMarkdown()');
		consoleObservableLogger.debug('<<< Exiting getDetailsMarkdown()');
		return this._buildDetailsMarkdown();
	}

	private _setVariant(variant: 'loading' | 'green' | 'orange' | 'red'): void {
		consoleObservableLogger.debug(`>>> Entering _setVariant(variant=${variant})`);
		this.domNode.classList.remove('green', 'orange', 'red', 'loading');
		this.domNode.classList.add(variant);
		consoleObservableLogger.debug(`<<< Exiting _setVariant(variant=${variant})`);
	}

	private _setIcon(icon: ThemeIcon): void {
		consoleObservableLogger.debug(`>>> Entering _setIcon(icon=${icon})`);
		this._iconEl.textContent = '';
		this._iconEl.className = 'tool-risk-icon ' + ThemeIcon.asClassName(icon);
		consoleObservableLogger.debug(`<<< Exiting _setIcon(icon=${icon})`);
	}

	private _setHover(content: string): void {
		consoleObservableLogger.debug(`>>> Entering _setHover(content=${content})`);
		this._hoverStore.clear();
		this._hoverStore.add(this._hoverService.setupManagedHover(getDefaultHoverDelegate('mouse'), this.domNode, content));
		consoleObservableLogger.debug(`<<< Exiting _setHover(content=${content})`);
	}

	private _refreshDetailsHover(): void {
		consoleObservableLogger.debug('>>> Entering _refreshDetailsHover()');
		this._detailsHoverStore.clear();
		const md = this._buildDetailsMarkdown();
		consoleObservableLogger.debug(`_refreshDetailsHover(): md → ${md}`);
		const fallback = md.value.replace(/\$\([^)]+\)\s?/g, '');
		consoleObservableLogger.debug('<<< Exiting _refreshDetailsHover()');
		this._detailsHoverStore.add(this._hoverService.setupManagedHover(
			getDefaultHoverDelegate('element'),
			this._detailsIconEl,
			{ markdown: md, markdownNotSupportedFallback: fallback },
		));
	}

	private _buildDetailsMarkdown(): IMarkdownString {
		const aiNote = localize('toolRisk.aiGenerated', "Risk assessments are AI-generated and may be inaccurate.");
		consoleObservableLogger.debug(`_buildDetailsMarkdown(): aiNote → ${aiNote}`);
		const details = this._details;
		const md = new MarkdownString(undefined, {
			supportThemeIcons: true,
			isTrusted: typeof details === 'object' && details ? details.isTrusted : undefined,
		});
		md.appendText(aiNote);
		consoleObservableLogger.debug(`_buildDetailsMarkdown(): md → ${md}`);
		consoleObservableLogger.debug('>>> Entering _buildDetailsMarkdown()');
		if (details) {
			md.appendMarkdown('\n\n');
			if (typeof details === 'string') {
				md.appendText(details);
			} else {
				md.appendMarkdown(details.value);
			}
		}
		consoleObservableLogger.debug('<<< Exiting _buildDetailsMarkdown()');
		return md;
	}
}
