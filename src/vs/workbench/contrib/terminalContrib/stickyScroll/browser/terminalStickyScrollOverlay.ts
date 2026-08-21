/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SerializeAddon as SerializeAddonType } from '@xterm/addon-serialize';
import type { WebglAddon as WebglAddonType } from '@xterm/addon-webgl';
import type { LigaturesAddon as LigaturesAddonType } from '@xterm/addon-ligatures';
import type { IBufferLine, IMarker, ITerminalOptions, ITheme, Terminal as RawXtermTerminal, Terminal as XTermTerminal } from '@xterm/xterm';
import { $, addDisposableListener, addStandardDisposableListener, getWindow } from '../../../../../base/browser/dom.js';
import { debounce, throttle } from '../../../../../base/common/decorators.js';
import { Event } from '../../../../../base/common/event.js';
import { Disposable, MutableDisposable, combinedDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { removeAnsiEscapeCodes } from '../../../../../base/common/strings.js';
import './media/stickyScroll.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize } from '../../../../../nls.js';
import { IMenu, IMenuService, MenuId } from '../../../../../platform/actions/common/actions.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { ICommandDetectionCapability, ITerminalCommand } from '../../../../../platform/terminal/common/capabilities/capabilities.js';
import { ICurrentPartialCommand, isFullTerminalCommand } from '../../../../../platform/terminal/common/capabilities/commandDetection/terminalCommand.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { ITerminalConfigurationService, ITerminalInstance, IXtermColorProvider, IXtermTerminal } from '../../../terminal/browser/terminal.js';
import { openContextMenu } from '../../../terminal/browser/terminalContextMenu.js';
import { IXtermCore } from '../../../terminal/browser/xterm-private.js';
import { TERMINAL_CONFIG_SECTION, TerminalCommandId } from '../../../terminal/common/terminal.js';
import { terminalStrings } from '../../../terminal/common/terminalStrings.js';
import { TerminalStickyScrollSettingId } from '../common/terminalStickyScrollConfiguration.js';
import { terminalStickyScrollBackground, terminalStickyScrollHoverBackground } from './terminalStickyScrollColorRegistry.js';
import { XtermAddonImporter } from '../../../terminal/browser/xterm/xtermAddonImporter.js';

const enum OverlayState {
	/** Initial state/disabled by the alt buffer. */
	Off = 0,
	On = 1
}

const enum CssClasses {
	Visible = 'visible'
}

const enum Constants {
	StickyScrollPercentageCap = 0.4
}

export class TerminalStickyScrollOverlay extends Disposable {
	private _stickyScrollOverlay?: RawXtermTerminal;

	private readonly _xtermAddonLoader = new XtermAddonImporter();
	private _serializeAddon?: SerializeAddonType;
	private readonly _webglAddon: MutableDisposable<WebglAddonType> = this._register(new MutableDisposable());
	private _webglAddonCustomGlyphs?: boolean;
	private _ligaturesAddon?: LigaturesAddonType;

	private _element?: HTMLElement;
	private _currentStickyCommand?: ITerminalCommand | ICurrentPartialCommand;
	private _currentContent?: string;
	private _contextMenu: IMenu;

	private readonly _refreshListeners = this._register(new MutableDisposable());

	private _state: OverlayState = OverlayState.Off;
	private _isRefreshQueued = false;
	private _rawMaxLineCount: number = 5;
	private _ignoredCommands: string[] = [];
	private _pendingShowOperation = false;

	constructor(
		private readonly _instance: ITerminalInstance,
		private readonly _xterm: IXtermTerminal & { raw: RawXtermTerminal },
		private readonly _xtermColorProvider: IXtermColorProvider,
		private readonly _commandDetection: ICommandDetectionCapability,
		xtermCtor: Promise<typeof XTermTerminal>,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IContextMenuService private readonly _contextMenuService: IContextMenuService,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
		@IMenuService menuService: IMenuService,
		@ITerminalConfigurationService private readonly _terminalConfigurationService: ITerminalConfigurationService,
		@IThemeService private readonly _themeService: IThemeService,
	) {
		super();

		this._contextMenu = this._register(menuService.createMenu(MenuId.TerminalStickyScrollContext, contextKeyService));

		// Only show sticky scroll in the normal buffer
		this._register(Event.runAndSubscribe(this._xterm.raw.buffer.onBufferChange, buffer => {
			this._setState((buffer ?? this._xterm.raw.buffer.active).type === 'normal' ? OverlayState.On : OverlayState.Off);
		}));

		// React to configuration changes
		this._register(Event.runAndSubscribe(configurationService.onDidChangeConfiguration, e => {
			if (!e || e.affectsConfiguration(TerminalStickyScrollSettingId.MaxLineCount)) {
				this._rawMaxLineCount = configurationService.getValue(TerminalStickyScrollSettingId.MaxLineCount);
			}
			if (!e || e.affectsConfiguration(TerminalStickyScrollSettingId.IgnoredCommands)) {
				this._ignoredCommands = configurationService.getValue(TerminalStickyScrollSettingId.IgnoredCommands);
			}
		}));

		// React to terminal location changes
		this._register(this._instance.onDidChangeTarget(() => this._syncOptions()));

		// Eagerly create the overlay
		xtermCtor.then(ctor => {
			if (this._store.isDisposed) {
				return;
			}
			this._stickyScrollOverlay = this._register(new ctor({
				rows: 1,
				cols: this._xterm.raw.cols,
				allowProposedApi: true,
				...this._getOptions()
			}));
			this._refreshGpuAcceleration();

			this._register(configurationService.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration(TERMINAL_CONFIG_SECTION)) {
					this._syncOptions();
				}
			}));
			this._register(this._themeService.onDidColorThemeChange(() => {
				this._syncOptions();
			}));
			this._register(this._xterm.raw.onResize(() => {
				this._syncOptions();
				this._refresh();
			}));
			this._register(this._instance.onDidChangeVisibility(isVisible => {
				if (isVisible) {
					this._refresh();
				}
			}));

			this._xtermAddonLoader.importAddon('serialize').then(SerializeAddon => {
				if (this._store.isDisposed) {
					return;
				}
				this._serializeAddon = this._register(new SerializeAddon());
				this._xterm.raw.loadAddon(this._serializeAddon);
				// Trigger a render as the serialize addon is required to render
				this._refresh();
			});
		});
	}

	lockHide() {
		consoleObservableLogger.debug('>>> Entering lockHide()');
		this._element?.classList.add('lock-hide');
		consoleObservableLogger.debug('<<< Exiting lockHide()');
	}

	unlockHide() {
		consoleObservableLogger.debug('>>> Entering unlockHide()');
		this._element?.classList.remove('lock-hide');
		consoleObservableLogger.debug('<<< Exiting unlockHide()');
	}

	private _setState(state: OverlayState) {
		consoleObservableLogger.debug(`>>> Entering _setState(state=${state})`);
		if (this._state === state) {
			return;
		}
		this._state = state;
		switch (state) {
			case OverlayState.Off: {
				this._setVisible(false);
				this._uninstallRefreshListeners();
				break;
			}
			case OverlayState.On: {
				this._refresh();
				this._installRefreshListeners();
				break;
			}
			consoleObservableLogger.debug(`_setState(state=${state}): this._state → ${this._state}`);
		}
		consoleObservableLogger.debug(`<<< Exiting _setState(state=${state})`);
	}

	private _installRefreshListeners() {
		consoleObservableLogger.debug('>>> Entering _installRefreshListeners()');
		if (!this._refreshListeners.value) {
			this._refreshListeners.value = combinedDisposable(
				Event.any(
					this._xterm.raw.onScroll,
					this._xterm.raw.onLineFeed,
					// Rarely an update may be required after just a cursor move, like when
					// scrolling horizontally in a pager
					this._xterm.raw.onCursorMove,
				)(() => this._refresh()),
				// eslint-disable-next-line no-restricted-syntax
				addStandardDisposableListener(this._xterm.raw.element!.querySelector('.xterm-viewport')!, 'scroll', () => this._refresh()),
			);
			consoleObservableLogger.debug('<<< Exiting _installRefreshListeners()');
		}
	}

	private _uninstallRefreshListeners() {
		consoleObservableLogger.debug('>>> Entering _uninstallRefreshListeners()');
		this._refreshListeners.clear();
		consoleObservableLogger.debug('<<< Exiting _uninstallRefreshListeners()');
	}

	private _setVisible(isVisible: boolean) {
		consoleObservableLogger.debug(`>>> Entering _setVisible(isVisible=${isVisible})`);
		if (isVisible) {
			this._pendingShowOperation = true;
			this._show();
		} else {
			this._hide();
			consoleObservableLogger.debug(`<<< Exiting _setVisible(isVisible=${isVisible})`);
		}
	}

	@debounce(100)
	private _show(): void {
		if (this._pendingShowOperation) {
			consoleObservableLogger.debug('>>> Entering _show()');
			this._ensureElement();
			this._element?.classList.toggle(CssClasses.Visible, true);
		}
		this._pendingShowOperation = false;
		consoleObservableLogger.debug(`_show(): this._pendingShowOperation → ${this._pendingShowOperation}`);
	}

	private _hide(): void {
		consoleObservableLogger.debug('>>> Entering _hide()');
		this._pendingShowOperation = false;
		this._element?.classList.toggle(CssClasses.Visible, false);
		consoleObservableLogger.debug(`_hide(): this._pendingShowOperation → ${this._pendingShowOperation}`);
	}

	private _refresh(): void {
		if (this._isRefreshQueued) {
			consoleObservableLogger.debug('>>> Entering _refresh()');
			consoleObservableLogger.debug('<<< Exiting _refresh()');
			return;
		}
		this._isRefreshQueued = true;
		queueMicrotask(() => {
			consoleObservableLogger.debug(`_refresh(): this._isRefreshQueued → ${this._isRefreshQueued}`);
			this._refreshNow();
			this._isRefreshQueued = false;
		});
	}

	private _refreshNow(): void {
		const command = this._commandDetection.getCommandForLine(this._xterm.raw.buffer.active.viewportY);
		consoleObservableLogger.debug(`_refreshNow(): command → ${command}`);

		// The command from viewportY + 1 is used because this one will not be obscured by sticky
		// scroll.
		this._currentStickyCommand = undefined;

		consoleObservableLogger.debug(`_refreshNow(): this._currentStickyCommand → ${this._currentStickyCommand}`);
		// No command or ignored command
		if (!command || this._isIgnoredCommand(command)) {
			consoleObservableLogger.debug('>>> Entering _refreshNow()');
			this._setVisible(false);
			consoleObservableLogger.debug('<<< Exiting _refreshNow()');
			return;
		}

		// Partial command
		if (!isFullTerminalCommand(command)) {
			const partialCommand = this._commandDetection.currentCommand;
			if (partialCommand?.commandStartMarker && partialCommand.commandExecutedMarker) {
				this._updateContent(partialCommand, partialCommand.commandStartMarker);
				return;
			}
			this._setVisible(false);
			return;
		}

		// If the marker doesn't exist or it was trimmed from scrollback
		const marker = command.marker;
		if (!marker || marker.line === -1) {
			// TODO: It would be nice if we kept the cached command around even if it was trimmed
			// from scrollback
			this._setVisible(false);
			return;
		}

		this._updateContent(command, marker);
	}

	private _updateContent(command: ITerminalCommand | ICurrentPartialCommand, startMarker: IMarker) {
		consoleObservableLogger.debug(`>>> Entering _updateContent(command=${command},startMarker=${startMarker})`);
		const xterm = this._xterm.raw;
		if (!xterm.element?.parentElement || !this._stickyScrollOverlay || !this._serializeAddon) {
			return;
		}

		// Hide sticky scroll if the prompt has been trimmed from the buffer
		if (command.promptStartMarker?.line === -1) {
			this._setVisible(false);
			return;
		}

		// Determine sticky scroll line count
		const buffer = xterm.buffer.active;
		const promptRowCount = command.getPromptRowCount();
		consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): promptRowCount → ${promptRowCount}`);
		const commandRowCount = command.getCommandRowCount();
		consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): commandRowCount → ${commandRowCount}`);
		const stickyScrollLineStart = startMarker.line - (promptRowCount - 1);
		consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): stickyScrollLineStart → ${stickyScrollLineStart}`);

		// Calculate the row offset, this is the number of rows that will be clipped from the top
		// of the sticky overlay because we do not want to show any content above the bounds of the
		// original terminal. This is done because it seems like scrolling flickers more when a
		// partial line can be drawn on the top.
		const isPartialCommand = !isFullTerminalCommand(command);
		consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): isPartialCommand → ${isPartialCommand}`);
		const rowOffset = !isPartialCommand && command.endMarker ? Math.max(buffer.viewportY - command.endMarker.line + 1, 0) : 0;
		consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): rowOffset → ${rowOffset}`);
		const maxLineCount = Math.min(this._rawMaxLineCount, Math.floor(xterm.rows * Constants.StickyScrollPercentageCap));
		consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): maxLineCount → ${maxLineCount}`);
		const stickyScrollLineCount = Math.min(promptRowCount + commandRowCount - 1, maxLineCount) - rowOffset;
		consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): stickyScrollLineCount → ${stickyScrollLineCount}`);
		const isTruncated = stickyScrollLineCount < promptRowCount + commandRowCount - 1;

		// Hide sticky scroll if it's currently on a line that contains it
		if (buffer.viewportY <= stickyScrollLineStart) {
			this._setVisible(false);
			return;
		}

		// Hide sticky scroll for the partial command if it looks like there is a pager like `less`
		// or `git log` active. This is done by checking if the bottom left cell contains the :
		// character and the cursor is immediately to its right. This improves the behavior of a
		// common case where the top of the text being viewport would otherwise be obscured.
		if (isPartialCommand && buffer.viewportY === buffer.baseY && buffer.cursorY === xterm.rows - 1) {
			const line = buffer.getLine(buffer.baseY + xterm.rows - 1);
			if (
				(buffer.cursorX === 1 && lineStartsWith(line, ':')) ||
				(buffer.cursorX === 5 && lineStartsWith(line, '(END)'))
			) {
				consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): line → ${line}`);
				this._setVisible(false);
				consoleObservableLogger.debug(`<<< Exiting lineStartsWith(line=${line},text=${text})`);
				return;
			}
		}

		// Get the line content of the command from the terminal
		const content = this._serializeAddon.serialize({
			range: {
				start: stickyScrollLineStart + rowOffset,
				end: stickyScrollLineStart + rowOffset + Math.max(stickyScrollLineCount - 1, 0)
			}
		}) + (isTruncated ? '\x1b[0m …' : '');

		// If a partial command's sticky scroll would show nothing, just hide it. This is another
		// edge case when using a pager or interactive editor.
		if (isPartialCommand && removeAnsiEscapeCodes(content).length === 0) {
			this._setVisible(false);
			return;
		}

		// Write content if it differs
		if (
			content && this._currentContent !== content ||
			this._stickyScrollOverlay.cols !== xterm.cols ||
			this._stickyScrollOverlay.rows !== stickyScrollLineCount
		) {
			this._stickyScrollOverlay.resize(this._stickyScrollOverlay.cols, stickyScrollLineCount);
			// Clear attrs, reset cursor position, clear right
			this._stickyScrollOverlay.write('\x1b[0m\x1b[H\x1b[2J');
			this._stickyScrollOverlay.write(content);
			this._currentContent = content;
			// DEBUG: Log to show the command line we know
			// this._stickyScrollOverlay.write(` [${command?.command}]`);
		}

		consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): this._currentContent → ${this._currentContent}`);
		if (content) {
			this._currentStickyCommand = command;
			this._setVisible(true);
			consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): this._currentStickyCommand → ${this._currentStickyCommand}`);

			// Position the sticky scroll such that it never overlaps the prompt/output of the
			// following command. This must happen after setVisible to ensure the element is
			// initialized.
			if (this._element) {
				const termBox = xterm.element.getBoundingClientRect();
				consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): termBox → ${termBox}`);
				// Only try reposition if the element is visible, if not a refresh will occur when
				// it becomes visible
				if (termBox.height > 0) {
					const rowHeight = termBox.height / xterm.rows;
					const overlayHeight = stickyScrollLineCount * rowHeight;

					// Adjust sticky scroll content if it would below the end of the command, obscuring the
					// following command.
					let endMarkerOffset = 0;
					consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): endMarkerOffset → ${endMarkerOffset}`);
					if (!isPartialCommand && command.endMarker && command.endMarker.line !== -1) {
						const lastLine = Math.min(command.endMarker.line, buffer.baseY + buffer.cursorY);
						consoleObservableLogger.debug(`_updateContent(command=${command},startMarker=${startMarker}): lastLine → ${lastLine}`);
						if (buffer.viewportY + stickyScrollLineCount > lastLine) {
							const diff = buffer.viewportY + stickyScrollLineCount - lastLine;
							endMarkerOffset = diff * rowHeight;
						}
					}

					this._element.style.bottom = `${termBox.height - overlayHeight + 1 + endMarkerOffset}px`;
				}
			}
		} else {
			this._setVisible(false);
		}
		consoleObservableLogger.debug(`<<< Exiting _updateContent(command=${command},startMarker=${startMarker})`);
	}

	private _ensureElement() {
		consoleObservableLogger.debug('>>> Entering _ensureElement()');
		if (
			// The element is already created
			this._element ||
			// If the overlay is yet to be created, the terminal cannot be opened so defer to next call
			!this._stickyScrollOverlay ||
			// The xterm.js instance isn't opened yet
			!this._xterm?.raw.element?.parentElement
		) {
			return;
		}

		const overlay = this._stickyScrollOverlay;

		const hoverOverlay = $('.hover-overlay');
		consoleObservableLogger.debug(`_ensureElement(): hoverOverlay → ${hoverOverlay}`);
		this._element = $('.terminal-sticky-scroll', undefined, hoverOverlay);
		this._xterm.raw.element.parentElement.append(this._element);
		this._register(toDisposable(() => this._element?.remove()));

		// Fill tooltip
		let hoverTitle = localize('stickyScrollHoverTitle', 'Navigate to Command');
		consoleObservableLogger.debug(`_ensureElement(): hoverTitle → ${hoverTitle}`);
		const scrollToPreviousCommandKeybinding = this._keybindingService.lookupKeybinding(TerminalCommandId.ScrollToPreviousCommand);
		consoleObservableLogger.debug(`_ensureElement(): scrollToPreviousCommandKeybinding → ${scrollToPreviousCommandKeybinding}`);
		if (scrollToPreviousCommandKeybinding) {
			const label = scrollToPreviousCommandKeybinding.getLabel();
			if (label) {
				hoverTitle += '\n' + localize('labelWithKeybinding', "{0} ({1})", terminalStrings.scrollToPreviousCommand.value, label);
			}
		}
		const scrollToNextCommandKeybinding = this._keybindingService.lookupKeybinding(TerminalCommandId.ScrollToNextCommand);
		consoleObservableLogger.debug(`_ensureElement(): scrollToNextCommandKeybinding → ${scrollToNextCommandKeybinding}`);
		if (scrollToNextCommandKeybinding) {
			const label = scrollToNextCommandKeybinding.getLabel();
			consoleObservableLogger.debug(`_ensureElement(): label → ${label}`);
			if (label) {
				hoverTitle += '\n' + localize('labelWithKeybinding', "{0} ({1})", terminalStrings.scrollToNextCommand.value, label);
			}
		}
		hoverOverlay.title = hoverTitle;
		consoleObservableLogger.debug(`_ensureElement(): hoverOverlay.title → ${hoverOverlay.title}`);

		interface XtermWithCore extends XTermTerminal {
			_core: IXtermCore;
		}
		const scrollBarWidth = (this._xterm.raw as XtermWithCore)._core.viewport?.scrollBarWidth;
		consoleObservableLogger.debug(`_ensureElement(): scrollBarWidth → ${scrollBarWidth}`);
		if (scrollBarWidth !== undefined) {
			this._element.style.right = `${scrollBarWidth}px`;
		}

		this._stickyScrollOverlay.open(this._element);

		// Prevent tab key from being handled by the xterm overlay to allow natural tab navigation
		this._stickyScrollOverlay.attachCustomKeyEventHandler((event: KeyboardEvent) => {
			if (event.key === 'Tab') {
				return false;
			}
			return true;
		});

		this._xtermAddonLoader.importAddon('ligatures').then(LigaturesAddon => {
			if (this._store.isDisposed || !this._stickyScrollOverlay) {
				return;
			}
			this._ligaturesAddon = new LigaturesAddon();
			this._stickyScrollOverlay.loadAddon(this._ligaturesAddon);
		});

		// Scroll to the command on click
		this._register(addStandardDisposableListener(hoverOverlay, 'click', () => {
			if (this._xterm && this._currentStickyCommand) {
				this._xterm.markTracker.revealCommand(this._currentStickyCommand);
				this._instance.focus();
			}
		}));

		// Forward mouse events to the terminal
		this._register(addStandardDisposableListener(hoverOverlay, 'wheel', e => this._xterm?.raw.element?.dispatchEvent(new WheelEvent(e.type, e))));

		// Context menu - stop propagation on mousedown because rightClickBehavior listens on
		// mousedown, not contextmenu
		this._register(addDisposableListener(hoverOverlay, 'mousedown', e => {
			e.stopImmediatePropagation();
			e.preventDefault();
		}));
		this._register(addDisposableListener(hoverOverlay, 'contextmenu', e => {
			e.stopImmediatePropagation();
			e.preventDefault();
			openContextMenu(getWindow(hoverOverlay), e, this._instance, this._contextMenu, this._contextMenuService);
		}));

		// Instead of juggling decorations for hover styles, swap out the theme to indicate the
		// hover state. This comes with the benefit over other methods of working well with special
		// decorative characters like powerline symbols.
		this._register(addStandardDisposableListener(hoverOverlay, 'mouseover', () => overlay.options.theme = this._getTheme(true)));
		this._register(addStandardDisposableListener(hoverOverlay, 'mouseleave', () => overlay.options.theme = this._getTheme(false)));
		consoleObservableLogger.debug('<<< Exiting _ensureElement()');
	}

	@throttle(0)
	private _syncOptions() {
		consoleObservableLogger.debug('>>> Entering _syncOptions()');
		if (!this._stickyScrollOverlay) {
			return;
		}
		this._stickyScrollOverlay.resize(this._xterm.raw.cols, this._stickyScrollOverlay.rows);
		this._stickyScrollOverlay.options = this._getOptions();
		this._refreshGpuAcceleration();
		consoleObservableLogger.debug('<<< Exiting _syncOptions()');
	}

	private _getOptions(): ITerminalOptions {
		consoleObservableLogger.debug('>>> Entering _getOptions()');
		const o = this._xterm.raw.options;
		consoleObservableLogger.debug('<<< Exiting _getOptions()');
		return {
			cursorInactiveStyle: 'none',
			scrollback: 0,
			logLevel: 'off',

			theme: this._getTheme(false),
			documentOverride: o.documentOverride,
			fontFamily: o.fontFamily,
			fontWeight: o.fontWeight,
			fontWeightBold: o.fontWeightBold,
			fontSize: o.fontSize,
			letterSpacing: o.letterSpacing,
			lineHeight: o.lineHeight,
			drawBoldTextInBrightColors: o.drawBoldTextInBrightColors,
			minimumContrastRatio: o.minimumContrastRatio,
			tabStopWidth: o.tabStopWidth,
		};
	}

	@throttle(0)
	private async _refreshGpuAcceleration() {
		consoleObservableLogger.debug('>>> Entering _refreshGpuAcceleration()');
		if (this._shouldLoadWebgl() && (!this._webglAddon.value || this._webglAddonCustomGlyphs !== this._terminalConfigurationService.config.customGlyphs)) {
			const WebglAddon = await this._xtermAddonLoader.importAddon('webgl');
			consoleObservableLogger.debug(`_refreshGpuAcceleration(): WebglAddon → ${WebglAddon}`);
			if (this._store.isDisposed) {
				return;
			}
			// Dispose of existing addon before creating a new one to avoid leaking WebGL contexts
			this._webglAddon.value = new WebglAddon({
				customGlyphs: this._terminalConfigurationService.config.customGlyphs
			});
			this._webglAddonCustomGlyphs = this._terminalConfigurationService.config.customGlyphs;
			this._stickyScrollOverlay?.loadAddon(this._webglAddon.value);
		} else if (!this._shouldLoadWebgl() && this._webglAddon.value) {
			consoleObservableLogger.debug(`_refreshGpuAcceleration(): this._webglAddonCustomGlyphs → ${this._webglAddonCustomGlyphs}`);
			this._webglAddon.clear();
		}
		consoleObservableLogger.debug('<<< Exiting _refreshGpuAcceleration()');
	}

	private _shouldLoadWebgl(): boolean {
		consoleObservableLogger.debug('>>> Entering _shouldLoadWebgl()');
		consoleObservableLogger.debug('<<< Exiting _shouldLoadWebgl()');
		return this._terminalConfigurationService.config.gpuAcceleration === 'auto' || this._terminalConfigurationService.config.gpuAcceleration === 'on';
	}

	private _getTheme(isHovering: boolean): ITheme {
		consoleObservableLogger.debug(`>>> Entering _getTheme(isHovering=${isHovering})`);
		const theme = this._themeService.getColorTheme();
		consoleObservableLogger.debug(`<<< Exiting _getTheme(isHovering=${isHovering})`);
		return {
			...this._xterm.getXtermTheme(),
			background: isHovering
				? theme.getColor(terminalStickyScrollHoverBackground)?.toString() ?? this._xtermColorProvider.getBackgroundColor(theme)?.toString()
				: theme.getColor(terminalStickyScrollBackground)?.toString() ?? this._xtermColorProvider.getBackgroundColor(theme)?.toString(),
			selectionBackground: undefined,
			selectionInactiveBackground: undefined
		};
	}

	private _isIgnoredCommand(command: ITerminalCommand | ICurrentPartialCommand): boolean {
		if (!command.command) {
			consoleObservableLogger.debug(`>>> Entering _isIgnoredCommand(command=${command})`);
			consoleObservableLogger.debug(`<<< Exiting _isIgnoredCommand(command=${command})`);
			return false;
		}
		const trimmedCommand = command.command.trim().toLowerCase();
		consoleObservableLogger.debug(`_isIgnoredCommand(command=${command}): trimmedCommand → ${trimmedCommand}`);
		return this._ignoredCommands.some(cmd => cmd.toLowerCase() === trimmedCommand);
	}
}

function lineStartsWith(line: IBufferLine | undefined, text: string): boolean {
	if (!line) {
		return false;
	}
	for (let i = 0; i < text.length; i++) {
		if (line.getCell(i)?.getChars() !== text[i]) {
			return false;
		}
	}
	return true;
}
