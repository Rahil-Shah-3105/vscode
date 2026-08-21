/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/exceptionWidget.css';
import * as nls from '../../../../nls.js';
import * as dom from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ZoneWidget } from '../../../../editor/contrib/zoneWidget/browser/zoneWidget.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { IExceptionInfo, IDebugSession, IDebugEditorContribution, EDITOR_CONTRIBUTION_ID } from '../common/debug.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { IThemeService, IColorTheme } from '../../../../platform/theme/common/themeService.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { Color } from '../../../../base/common/color.js';
import { registerColor } from '../../../../platform/theme/common/colorRegistry.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { DebugLinkHoverBehavior, DebugLinkHoverBehaviorTypeData, LinkDetector } from './linkDetector.js';
import { EditorOption } from '../../../../editor/common/config/editorOptions.js';
import { ActionBar } from '../../../../base/browser/ui/actionbar/actionbar.js';
import { Action } from '../../../../base/common/actions.js';
import { widgetClose } from '../../../../platform/theme/common/iconRegistry.js';
import { Range } from '../../../../editor/common/core/range.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';

const $ = dom.$;

// theming

const debugExceptionWidgetBorder = registerColor('debugExceptionWidget.border', '#a31515', nls.localize('debugExceptionWidgetBorder', 'Exception widget border color.'));
const debugExceptionWidgetBackground = registerColor('debugExceptionWidget.background', { dark: '#420b0d', light: '#f1dfde', hcDark: '#420b0d', hcLight: '#f1dfde' }, nls.localize('debugExceptionWidgetBackground', 'Exception widget background color.'));

export class ExceptionWidget extends ZoneWidget {

	private backgroundColor: Color | undefined;

	constructor(
		editor: ICodeEditor,
		private exceptionInfo: IExceptionInfo,
		private debugSession: IDebugSession | undefined,
		private readonly shouldScroll: () => boolean,
		@IThemeService themeService: IThemeService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IClipboardService private readonly clipboardService: IClipboardService
	) {
		super(editor, { showFrame: true, showArrow: true, isAccessible: true, frameWidth: 1, className: 'exception-widget-container' });

		this.applyTheme(themeService.getColorTheme());
		this._disposables.add(themeService.onDidColorThemeChange(this.applyTheme.bind(this)));

		this.create();
		const onDidLayoutChangeScheduler = new RunOnceScheduler(() => this._doLayout(undefined, undefined), 50);
		consoleObservableLogger.debug(`constructor(editor=${editor},exceptionInfo=${exceptionInfo},debugSession=${debugSession},shouldScroll=${shouldScroll},themeService=${themeService},instantiationService=${instantiationService},clipboardService=${clipboardService}): onDidLayoutChangeScheduler → ${onDidLayoutChangeScheduler}`);
		this._disposables.add(this.editor.onDidLayoutChange(() => onDidLayoutChangeScheduler.schedule()));
		this._disposables.add(onDidLayoutChangeScheduler);
	}

	private applyTheme(theme: IColorTheme): void {
		consoleObservableLogger.debug(`>>> Entering applyTheme(theme=${theme})`);
		this.backgroundColor = theme.getColor(debugExceptionWidgetBackground);
		const frameColor = theme.getColor(debugExceptionWidgetBorder);
		this.style({
			arrowColor: frameColor,
			frameColor: frameColor
		}); // style() will trigger _applyStyles
		consoleObservableLogger.debug(`<<< Exiting applyTheme(theme=${theme})`);
	}

	protected override _applyStyles(): void {
		if (this.container) {
			consoleObservableLogger.debug('>>> Entering _applyStyles()');
			consoleObservableLogger.debug('<<< Exiting _applyStyles()');
			this.container.style.backgroundColor = this.backgroundColor ? this.backgroundColor.toString() : '';
		}
		super._applyStyles();
	}

	protected _fillContainer(container: HTMLElement): void {
		this.setCssClass('exception-widget');
		// Set the font size and line height to the one from the editor configuration.
		const fontInfo = this.editor.getOption(EditorOption.fontInfo);
		consoleObservableLogger.debug(`_fillContainer(container=${container}): fontInfo → ${fontInfo}`);
		container.style.fontSize = `${fontInfo.fontSize}px`;
		container.style.lineHeight = `${fontInfo.lineHeight}px`;
		container.tabIndex = 0;
		consoleObservableLogger.debug(`_fillContainer(container=${container}): container.tabIndex → ${container.tabIndex}`);
		const title = $('.title');
		consoleObservableLogger.debug(`_fillContainer(container=${container}): title → ${title}`);
		const label = $('.label');
		consoleObservableLogger.debug(`_fillContainer(container=${container}): label → ${label}`);
		dom.append(title, label);
		const actions = $('.actions');
		consoleObservableLogger.debug(`_fillContainer(container=${container}): actions → ${actions}`);
		dom.append(title, actions);
		label.textContent = this.exceptionInfo.id ? nls.localize('exceptionThrownWithId', 'Exception has occurred: {0}', this.exceptionInfo.id) : nls.localize('exceptionThrown', 'Exception has occurred.');
		let ariaLabel = label.textContent;

		const actionBar = this._disposables.add(new ActionBar(actions));
		consoleObservableLogger.debug(`_fillContainer(container=${container}): actionBar → ${actionBar}`);
		actionBar.push(new Action('editor.copyExceptionInfo', nls.localize('copy', "Copy"), ThemeIcon.asClassName(Codicon.copy), true, async () => {
			consoleObservableLogger.debug(`>>> Entering _fillContainer(container=${container})`);
			const clipboardText = this.buildExceptionText();
			await this.clipboardService.writeText(clipboardText);
			consoleObservableLogger.debug(`<<< Exiting _fillContainer(container=${container})`);
			consoleObservableLogger.debug(`_fillContainer(container=${container}): clipboardText → ${clipboardText}`);
		}), { label: false, icon: true });
		actionBar.push(new Action('editor.closeExceptionWidget', nls.localize('close', "Close"), ThemeIcon.asClassName(widgetClose), true, async () => {
			const contribution = this.editor.getContribution<IDebugEditorContribution>(EDITOR_CONTRIBUTION_ID);
			consoleObservableLogger.debug(`_fillContainer(container=${container}): contribution → ${contribution}`);
			contribution?.closeExceptionWidget();
		}), { label: false, icon: true });

		dom.append(container, title);

		if (this.exceptionInfo.description) {
			const description = $('.description');
			consoleObservableLogger.debug(`_fillContainer(container=${container}): description → ${description}`);
			description.textContent = this.exceptionInfo.description;
			ariaLabel += ', ' + this.exceptionInfo.description;
			consoleObservableLogger.debug(`_fillContainer(container=${container}): description.textContent → ${description.textContent}`);
			dom.append(container, description);
		}

		if (this.exceptionInfo.details && this.exceptionInfo.details.stackTrace) {
			const stackTrace = $('.stack-trace');
			consoleObservableLogger.debug(`_fillContainer(container=${container}): stackTrace → ${stackTrace}`);
			const linkDetector = this.instantiationService.createInstance(LinkDetector);
			consoleObservableLogger.debug(`_fillContainer(container=${container}): linkDetector → ${linkDetector}`);
			const hoverBehaviour: DebugLinkHoverBehaviorTypeData = {
				store: this._disposables,
				type: DebugLinkHoverBehavior.Rich,
			};
			const linkedStackTrace = linkDetector.linkify(this.exceptionInfo.details.stackTrace, hoverBehaviour, true, this.debugSession ? this.debugSession.root : undefined, undefined);
			consoleObservableLogger.debug(`_fillContainer(container=${container}): linkedStackTrace → ${linkedStackTrace}`);
			stackTrace.appendChild(linkedStackTrace);
			dom.append(container, stackTrace);
			ariaLabel += ', ' + this.exceptionInfo.details.stackTrace;
		}
		container.setAttribute('aria-label', ariaLabel);
	}

	protected override _doLayout(_heightInPixel: number | undefined, _widthInPixel: number | undefined): void {
		consoleObservableLogger.debug(`>>> Entering _doLayout(_heightInPixel=${_heightInPixel},_widthInPixel=${_widthInPixel})`);
		// Reload the height with respect to the exception text content and relayout it to match the line count.
		this.container!.style.height = 'initial';

		const lineHeight = this.editor.getOption(EditorOption.lineHeight);
		consoleObservableLogger.debug(`_doLayout(_heightInPixel=${_heightInPixel},_widthInPixel=${_widthInPixel}): lineHeight → ${lineHeight}`);
		const arrowHeight = Math.round(lineHeight / 3);
		consoleObservableLogger.debug(`_doLayout(_heightInPixel=${_heightInPixel},_widthInPixel=${_widthInPixel}): arrowHeight → ${arrowHeight}`);
		const computedLinesNumber = Math.ceil((this.container!.offsetHeight + arrowHeight) / lineHeight);
		consoleObservableLogger.debug(`_doLayout(_heightInPixel=${_heightInPixel},_widthInPixel=${_widthInPixel}): computedLinesNumber → ${computedLinesNumber}`);

		this._relayout(computedLinesNumber);
		consoleObservableLogger.debug(`<<< Exiting _doLayout(_heightInPixel=${_heightInPixel},_widthInPixel=${_widthInPixel})`);
	}

	protected override revealRange(range: Range, isLastLine: boolean): void {
		// Only reveal/scroll if this widget should scroll
		// For inactive editors, skip the reveal to prevent scrolling
		if (this.shouldScroll()) {
			consoleObservableLogger.debug(`>>> Entering revealRange(range=${range},isLastLine=${isLastLine})`);
			super.revealRange(range, isLastLine);
			consoleObservableLogger.debug(`<<< Exiting revealRange(range=${range},isLastLine=${isLastLine})`);
		}
	}

	private buildExceptionText(): string {
		const parts: string[] = [];
		if (this.exceptionInfo.id) {
			consoleObservableLogger.debug('>>> Entering buildExceptionText()');
			consoleObservableLogger.debug('<<< Exiting buildExceptionText()');
			parts.push(nls.localize('exceptionThrownWithId', 'Exception has occurred: {0}', this.exceptionInfo.id));
		} else {
			parts.push(nls.localize('exceptionThrown', 'Exception has occurred.'));
		}
		if (this.exceptionInfo.description) {
			parts.push(this.exceptionInfo.description);
		}
		if (this.exceptionInfo.details?.stackTrace) {
			parts.push(this.exceptionInfo.details.stackTrace);
		}
		return parts.join('\n');
	}

	focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		// Focus into the container for accessibility purposes so the exception and stack trace gets read
		this.container?.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	override hasFocus(): boolean {
		if (!this.container) {
			consoleObservableLogger.debug('>>> Entering hasFocus()');
		consoleObservableLogger.debug('<<< Exiting hasFocus()');
			return false;
		}

		return dom.isAncestorOfActiveElement(this.container);
	}

	getWhitespaceHeight(): number {
		// Returns the height of the whitespace zone from the editor's whitespaces
		// This is more accurate than the container height as it includes the actual zone dimensions
		if (!this._viewZone || !this._viewZone.id) {
			consoleObservableLogger.debug('>>> Entering getWhitespaceHeight()');
			consoleObservableLogger.debug('<<< Exiting getWhitespaceHeight()');
			return 0;
		}

		const whitespaces = this.editor.getWhitespaces();
		const whitespace = whitespaces.find(ws => ws.id === this._viewZone!.id);
		consoleObservableLogger.debug(`getWhitespaceHeight(): whitespaces → ${whitespaces}`);
		return whitespace ? whitespace.height : 0;
	}
}
