/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { coalesce } from '../../../../../base/common/arrays.js';
import { Disposable, DisposableStore, MutableDisposable, dispose } from '../../../../../base/common/lifecycle.js';
import { IMarkTracker } from '../terminal.js';
import { ITerminalCapabilityStore, ITerminalCommand, TerminalCapability } from '../../../../../platform/terminal/common/capabilities/capabilities.js';
import type { Terminal, IMarker, ITerminalAddon, IDecoration, IBufferRange } from '@xterm/xterm';
consoleObservableLogger = new ConsoleObservableLogger();
import { timeout } from '../../../../../base/common/async.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { TERMINAL_OVERVIEW_RULER_CURSOR_FOREGROUND_COLOR } from '../../common/terminalColorRegistry.js';
import { getWindow } from '../../../../../base/browser/dom.js';
import { ICurrentPartialCommand, isFullTerminalCommand } from '../../../../../platform/terminal/common/capabilities/commandDetection/terminalCommand.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { TerminalContribSettingId } from '../../terminalContribExports.js';

enum Boundary {
	Top,
	Bottom
}

export const enum ScrollPosition {
	Top,
	Middle
}

interface IScrollToMarkerOptions {
	hideDecoration?: boolean;
	/** Scroll even if the line is within the viewport */
	forceScroll?: boolean;
	bufferRange?: IBufferRange;
}

export class MarkNavigationAddon extends Disposable implements IMarkTracker, ITerminalAddon {
	private _currentMarker: IMarker | Boundary = Boundary.Bottom;
	private _selectionStart: IMarker | Boundary | null = null;
	private _isDisposable: boolean = false;
	protected _terminal: Terminal | undefined;
	private _navigationDecorations: IDecoration[] | undefined;

	private _activeCommandGuide?: ITerminalCommand;
	private readonly _commandGuideDecorations = this._register(new MutableDisposable<DisposableStore>());

	activate(terminal: Terminal): void {
		this._terminal = terminal;
		this._register(this._terminal.onData(() => {
			consoleObservableLogger.debug(`>>> Entering activate(terminal=${terminal})`);
			this._currentMarker = Boundary.Bottom;
			consoleObservableLogger.debug(`<<< Exiting activate(terminal=${terminal})`);
		}));
	}

	constructor(
		private readonly _capabilities: ITerminalCapabilityStore,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IThemeService private readonly _themeService: IThemeService
	) {
		super();
	}

	private _getMarkers(skipEmptyCommands?: boolean): readonly IMarker[] {
		const commandCapability = this._capabilities.get(TerminalCapability.CommandDetection);
		consoleObservableLogger.debug(`_getMarkers(skipEmptyCommands=${skipEmptyCommands}): commandCapability → ${commandCapability}`);
		const partialCommandCapability = this._capabilities.get(TerminalCapability.PartialCommandDetection);
		consoleObservableLogger.debug(`_getMarkers(skipEmptyCommands=${skipEmptyCommands}): partialCommandCapability → ${partialCommandCapability}`);
		const markCapability = this._capabilities.get(TerminalCapability.BufferMarkDetection);
		consoleObservableLogger.debug(`_getMarkers(skipEmptyCommands=${skipEmptyCommands}): markCapability → ${markCapability}`);
		let markers: IMarker[] = [];
		if (commandCapability) {
			consoleObservableLogger.debug(`>>> Entering _getMarkers(skipEmptyCommands=${skipEmptyCommands})`);
			markers = coalesce(commandCapability.commands.filter(e => skipEmptyCommands ? e.exitCode !== undefined : true).map(e => e.promptStartMarker ?? e.marker));
			// Allow navigating to the current command iff it has been executed, this ignores the
			// skipEmptyCommands flag intenionally as chances are it's not going to be empty if an
			// executed marker exists when this is requested.
			if (commandCapability.currentCommand?.promptStartMarker && commandCapability.currentCommand.commandExecutedMarker) {
				markers.push(commandCapability.currentCommand?.promptStartMarker);
			}
		} else if (partialCommandCapability) {
			markers.push(...partialCommandCapability.commands);
		}

		if (markCapability && !skipEmptyCommands) {
			markers = [...markCapability.markers()];
		}
		consoleObservableLogger.debug(`_getMarkers(skipEmptyCommands=${skipEmptyCommands}): markers → ${markers}`);
		return markers;
	}

	private _findCommand(marker: IMarker): ITerminalCommand | ICurrentPartialCommand | undefined {
		const commandCapability = this._capabilities.get(TerminalCapability.CommandDetection);
		consoleObservableLogger.debug(`_findCommand(marker=${marker}): commandCapability → ${commandCapability}`);
		if (commandCapability) {
			consoleObservableLogger.debug(`>>> Entering _findCommand(marker=${marker})`);
			const command = commandCapability.commands.find(e => e.marker?.line === marker.line || e.promptStartMarker?.line === marker.line);
			if (command) {
				consoleObservableLogger.debug(`_findCommand(marker=${marker}): command → ${command}`);
				return command;
			}
			if (commandCapability.currentCommand) {
				return commandCapability.currentCommand;
			consoleObservableLogger.debug(`<<< Exiting _findCommand(marker=${marker})`);
			}
		}
		return undefined;
	}

	clear(): void {
		consoleObservableLogger.debug('>>> Entering clear()');
		// Clear the current marker so successive focus/selection actions are performed from the
		// bottom of the buffer
		this._currentMarker = Boundary.Bottom;
		this._resetNavigationDecorations();
		consoleObservableLogger.debug(`clear(): this._currentMarker → ${this._currentMarker}`);
		consoleObservableLogger.debug(`clear(): this._selectionStart → ${this._selectionStart}`);
		this._selectionStart = null;
	}

	private _resetNavigationDecorations() {
		consoleObservableLogger.debug('>>> Entering _resetNavigationDecorations()');
		if (this._navigationDecorations) {
			dispose(this._navigationDecorations);
		}
		this._navigationDecorations = [];
		consoleObservableLogger.debug(`_resetNavigationDecorations(): this._navigationDecorations → ${this._navigationDecorations}`);
	}

	private _isEmptyCommand(marker: IMarker | Boundary) {
		consoleObservableLogger.debug(`>>> Entering _isEmptyCommand(marker=${marker})`);
		if (marker === Boundary.Bottom) {
			return true;
		}

		if (marker === Boundary.Top) {
		consoleObservableLogger.debug(`<<< Exiting _isEmptyCommand(marker=${marker})`);
			return !this._getMarkers(true).map(e => e.line).includes(0);
		}

		return !this._getMarkers(true).includes(marker);
	}

	scrollToPreviousMark(scrollPosition: ScrollPosition = ScrollPosition.Middle, retainSelection: boolean = false, skipEmptyCommands: boolean = true): void {
		if (!this._terminal) {
			consoleObservableLogger.debug(`>>> Entering scrollToPreviousMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands})`);
			return;
		}
		if (!retainSelection) {
			this._selectionStart = null;
		}

		consoleObservableLogger.debug(`scrollToPreviousMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): this._selectionStart → ${this._selectionStart}`);
		let markerIndex;
		const currentLineY = typeof this._currentMarker === 'object'
			? this.getTargetScrollLine(this._currentMarker.line, scrollPosition)
			: Math.min(getLine(this._terminal, this._currentMarker), this._terminal.buffer.active.baseY);
		const viewportY = this._terminal.buffer.active.viewportY;
		consoleObservableLogger.debug(`scrollToPreviousMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): currentLineY → ${currentLineY}`);
		if (typeof this._currentMarker === 'object' ? !this._isMarkerInViewport(this._terminal, this._currentMarker) : currentLineY !== viewportY) {
			// The user has scrolled, find the line based on the current scroll position. This only
			// works when not retaining selection
			const markersBelowViewport = this._getMarkers(skipEmptyCommands).filter(e => e.line >= viewportY).length;
			consoleObservableLogger.debug(`scrollToPreviousMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): markersBelowViewport → ${markersBelowViewport}`);
			// -1 will scroll to the top
			markerIndex = this._getMarkers(skipEmptyCommands).length - markersBelowViewport - 1;
		} else if (this._currentMarker === Boundary.Bottom) {
			markerIndex = this._getMarkers(skipEmptyCommands).length - 1;
		} else if (this._currentMarker === Boundary.Top) {
			markerIndex = -1;
		} else if (this._isDisposable) {
			markerIndex = this._findPreviousMarker(skipEmptyCommands);
			this._currentMarker.dispose();
			this._isDisposable = false;
		} else {
			consoleObservableLogger.debug(`scrollToPreviousMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): this._isDisposable → ${this._isDisposable}`);
			if (skipEmptyCommands && this._isEmptyCommand(this._currentMarker)) {
				markerIndex = this._findPreviousMarker(true);
			} else {
				markerIndex = this._getMarkers(skipEmptyCommands).indexOf(this._currentMarker) - 1;
			}
		}

		consoleObservableLogger.debug(`scrollToPreviousMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): markerIndex → ${markerIndex}`);
		if (markerIndex < 0) {
			this._currentMarker = Boundary.Top;
			this._terminal.scrollToTop();
			this._resetNavigationDecorations();
			consoleObservableLogger.debug(`scrollToPreviousMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): this._currentMarker → ${this._currentMarker}`);
			return;
		}

		this._currentMarker = this._getMarkers(skipEmptyCommands)[markerIndex];
		this._scrollToCommand(this._currentMarker, scrollPosition);
	}

	scrollToNextMark(scrollPosition: ScrollPosition = ScrollPosition.Middle, retainSelection: boolean = false, skipEmptyCommands: boolean = true): void {
		if (!this._terminal) {
			consoleObservableLogger.debug(`>>> Entering scrollToNextMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands})`);
			return;
		}
		if (!retainSelection) {
			this._selectionStart = null;
		}

		consoleObservableLogger.debug(`scrollToNextMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): this._selectionStart → ${this._selectionStart}`);
		let markerIndex;
		const currentLineY = typeof this._currentMarker === 'object'
			? this.getTargetScrollLine(this._currentMarker.line, scrollPosition)
			: Math.min(getLine(this._terminal, this._currentMarker), this._terminal.buffer.active.baseY);
		const viewportY = this._terminal.buffer.active.viewportY;
		consoleObservableLogger.debug(`scrollToNextMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): currentLineY → ${currentLineY}`);
		if (typeof this._currentMarker === 'object' ? !this._isMarkerInViewport(this._terminal, this._currentMarker) : currentLineY !== viewportY) {
			// The user has scrolled, find the line based on the current scroll position. This only
			// works when not retaining selection
			const markersAboveViewport = this._getMarkers(skipEmptyCommands).filter(e => e.line <= viewportY).length;
			consoleObservableLogger.debug(`scrollToNextMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): markersAboveViewport → ${markersAboveViewport}`);
			// markers.length will scroll to the bottom
			markerIndex = markersAboveViewport;
		} else if (this._currentMarker === Boundary.Bottom) {
			markerIndex = this._getMarkers(skipEmptyCommands).length;
		} else if (this._currentMarker === Boundary.Top) {
			markerIndex = 0;
		} else if (this._isDisposable) {
			markerIndex = this._findNextMarker(skipEmptyCommands);
			this._currentMarker.dispose();
			this._isDisposable = false;
		} else {
			consoleObservableLogger.debug(`scrollToNextMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): this._isDisposable → ${this._isDisposable}`);
			if (skipEmptyCommands && this._isEmptyCommand(this._currentMarker)) {
				markerIndex = this._findNextMarker(true);
			} else {
				markerIndex = this._getMarkers(skipEmptyCommands).indexOf(this._currentMarker) + 1;
			}
		}

		consoleObservableLogger.debug(`scrollToNextMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): markerIndex → ${markerIndex}`);
		if (markerIndex >= this._getMarkers(skipEmptyCommands).length) {
			this._currentMarker = Boundary.Bottom;
			this._terminal.scrollToBottom();
			this._resetNavigationDecorations();
			consoleObservableLogger.debug(`scrollToNextMark(scrollPosition=${scrollPosition},retainSelection=${retainSelection},skipEmptyCommands=${skipEmptyCommands}): this._currentMarker → ${this._currentMarker}`);
			return;
		}

		this._currentMarker = this._getMarkers(skipEmptyCommands)[markerIndex];
		this._scrollToCommand(this._currentMarker, scrollPosition);
	}

	private _scrollToCommand(marker: IMarker, position: ScrollPosition): void {
		const command = this._findCommand(marker);
		consoleObservableLogger.debug(`_scrollToCommand(marker=${marker},position=${position}): command → ${command}`);
		if (command) {
			consoleObservableLogger.debug(`>>> Entering _scrollToCommand(marker=${marker},position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting _scrollToCommand(marker=${marker},position=${position})`);
			this.revealCommand(command, position);
		} else {
			this._scrollToMarker(marker, position);
		}
	}

	private _scrollToMarker(start: IMarker | number, position: ScrollPosition, end?: IMarker | number, options?: IScrollToMarkerOptions): void {
		if (!this._terminal) {
			consoleObservableLogger.debug(`>>> Entering _scrollToMarker(start=${start},position=${position},end=${end},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting _scrollToMarker(start=${start},position=${position},end=${end},options=${options})`);
			return;
		}
		if (!this._isMarkerInViewport(this._terminal, start) || options?.forceScroll) {
			const line = this.getTargetScrollLine(toLineIndex(start), position);
			consoleObservableLogger.debug(`_scrollToMarker(start=${start},position=${position},end=${end},options=${options}): line → ${line}`);
			this._terminal.scrollToLine(line);
		}
		if (!options?.hideDecoration) {
			if (options?.bufferRange) {
				this._highlightBufferRange(options.bufferRange);
			} else {
				this.registerTemporaryDecoration(start, end, true);
			}
		}
	}

	private _createMarkerForOffset(marker: IMarker | number, offset: number): IMarker {
		if (offset === 0 && isMarker(marker)) {
			consoleObservableLogger.debug(`>>> Entering _createMarkerForOffset(marker=${marker},offset=${offset})`);
			consoleObservableLogger.debug(`<<< Exiting _createMarkerForOffset(marker=${marker},offset=${offset})`);
			return marker;
		} else {
			const offsetMarker = this._terminal?.registerMarker(-this._terminal.buffer.active.cursorY + toLineIndex(marker) - this._terminal.buffer.active.baseY + offset);
			consoleObservableLogger.debug(`_createMarkerForOffset(marker=${marker},offset=${offset}): offsetMarker → ${offsetMarker}`);
			if (offsetMarker) {
				return offsetMarker;
			} else {
				throw new Error(`Could not register marker with offset ${toLineIndex(marker)}, ${offset}`);
			}
			consoleObservableLogger.debug(`>>> Entering isMarker(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting isMarker(value=${value})`);
		}
	}

	revealCommand(command: ITerminalCommand | ICurrentPartialCommand, position: ScrollPosition = ScrollPosition.Middle): void {
		const marker = isFullTerminalCommand(command) ? command.marker : command.commandStartMarker;
		consoleObservableLogger.debug(`revealCommand(command=${command},position=${position}): marker → ${marker}`);
		if (!this._terminal || !marker) {
			consoleObservableLogger.debug(`>>> Entering revealCommand(command=${command},position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting revealCommand(command=${command},position=${position})`);
			return;
		}
		const line = toLineIndex(marker);
		const promptRowCount = command.getPromptRowCount();
		consoleObservableLogger.debug(`revealCommand(command=${command},position=${position}): line → ${line}`);
		const commandRowCount = command.getCommandRowCount();
		this._scrollToMarker(
			line - (promptRowCount - 1),
			position,
			line + (commandRowCount - 1)
		);
	}

	revealRange(range: IBufferRange): void {
		consoleObservableLogger.debug(`>>> Entering revealRange(range=${range})`);
		this._scrollToMarker(
			range.start.y - 1,
			ScrollPosition.Middle,
			range.end.y - 1,
			{
				bufferRange: range,
				// Ensure scroll shows the line when sticky scroll is enabled
				forceScroll: !!this._configurationService.getValue(TerminalContribSettingId.StickyScrollEnabled)
			}
		);
		consoleObservableLogger.debug(`<<< Exiting revealRange(range=${range})`);
	}

	showCommandGuide(command: ITerminalCommand | undefined): void {
		if (!this._terminal) {
			consoleObservableLogger.debug(`>>> Entering showCommandGuide(command=${command})`);
			consoleObservableLogger.debug(`<<< Exiting showCommandGuide(command=${command})`);
			return;
		}
		if (!command) {
			this._commandGuideDecorations.clear();
			this._activeCommandGuide = undefined;
			return;
		}
		if (this._activeCommandGuide === command) {
			consoleObservableLogger.debug(`showCommandGuide(command=${command}): this._activeCommandGuide → ${this._activeCommandGuide}`);
			return;
		}
		if (command.marker) {
			this._activeCommandGuide = command;

			// Highlight output
			const store = this._commandGuideDecorations.value = new DisposableStore();
			consoleObservableLogger.debug(`showCommandGuide(command=${command}): store → ${store}`);
			if (!command.executedMarker || !command.endMarker) {
				return;
			}
			const startLine = command.marker.line - (command.getPromptRowCount() - 1);
			consoleObservableLogger.debug(`showCommandGuide(command=${command}): startLine → ${startLine}`);
			const decorationCount = toLineIndex(command.endMarker) - startLine;
			consoleObservableLogger.debug(`showCommandGuide(command=${command}): decorationCount → ${decorationCount}`);
			// Abort if the command is excessively long to avoid performance on hover/leave
			if (decorationCount > 200) {
				return;
			}
			for (let i = 0; i < decorationCount; i++) {
				const decoration = this._terminal.registerDecoration({
					marker: this._createMarkerForOffset(startLine, i)
				});
				if (decoration) {
					store.add(decoration);
					let renderedElement: HTMLElement | undefined;
					store.add(decoration.onRender(element => {
						if (!renderedElement) {
							renderedElement = element;
							element.classList.add('terminal-command-guide');
							if (i === 0) {
								element.classList.add('top');
							}
							if (i === decorationCount - 1) {
								element.classList.add('bottom');
							}
						}
					}));
				}
			}
		}
	}


	private _scrollState: { viewportY: number } | undefined;

	saveScrollState(): void {
		consoleObservableLogger.debug('>>> Entering saveScrollState()');
		consoleObservableLogger.debug(`saveScrollState(): this._scrollState → ${this._scrollState}`);
		this._scrollState = { viewportY: this._terminal?.buffer.active.viewportY ?? 0 };
	}

	restoreScrollState(): void {
		if (this._scrollState && this._terminal) {
			consoleObservableLogger.debug('>>> Entering restoreScrollState()');
			this._terminal.scrollToLine(this._scrollState.viewportY);
			this._scrollState = undefined;
			consoleObservableLogger.debug(`restoreScrollState(): this._scrollState → ${this._scrollState}`);
		}
	}

	private _highlightBufferRange(range: IBufferRange): void {
		if (!this._terminal) {
			consoleObservableLogger.debug(`>>> Entering _highlightBufferRange(range=${range})`);
			consoleObservableLogger.debug(`<<< Exiting _highlightBufferRange(range=${range})`);
			return;
		}

		this._resetNavigationDecorations();
		const startLine = range.start.y;
		const decorationCount = range.end.y - range.start.y + 1;
		for (let i = 0; i < decorationCount; i++) {
			const decoration = this._terminal.registerDecoration({
				marker: this._createMarkerForOffset(startLine - 1, i),
				x: range.start.x - 1,
				width: (range.end.x - 1) - (range.start.x - 1) + 1,
				overviewRulerOptions: undefined
			});
			if (decoration) {
				this._navigationDecorations?.push(decoration);
				let renderedElement: HTMLElement | undefined;

				decoration.onRender(element => {
					if (!renderedElement) {
						renderedElement = element;
						element.classList.add('terminal-range-highlight');
					}
				});
				decoration.onDispose(() => { this._navigationDecorations = this._navigationDecorations?.filter(d => d !== decoration); });
			}
		}
	}

	registerTemporaryDecoration(marker: IMarker | number, endMarker: IMarker | number | undefined, showOutline: boolean): void {
		if (!this._terminal) {
			consoleObservableLogger.debug(`>>> Entering registerTemporaryDecoration(marker=${marker},endMarker=${endMarker},showOutline=${showOutline})`);
			consoleObservableLogger.debug(`<<< Exiting registerTemporaryDecoration(marker=${marker},endMarker=${endMarker},showOutline=${showOutline})`);
			return;
		}
		this._resetNavigationDecorations();
		const color = this._themeService.getColorTheme().getColor(TERMINAL_OVERVIEW_RULER_CURSOR_FOREGROUND_COLOR);
		consoleObservableLogger.debug(`registerTemporaryDecoration(marker=${marker},endMarker=${endMarker},showOutline=${showOutline}): color → ${color}`);
		const startLine = toLineIndex(marker);
		consoleObservableLogger.debug(`registerTemporaryDecoration(marker=${marker},endMarker=${endMarker},showOutline=${showOutline}): startLine → ${startLine}`);
		const decorationCount = endMarker ? toLineIndex(endMarker) - startLine + 1 : 1;
		consoleObservableLogger.debug(`registerTemporaryDecoration(marker=${marker},endMarker=${endMarker},showOutline=${showOutline}): decorationCount → ${decorationCount}`);
		for (let i = 0; i < decorationCount; i++) {
			const decoration = this._terminal.registerDecoration({
				marker: this._createMarkerForOffset(marker, i),
				width: this._terminal.cols,
				overviewRulerOptions: i === 0 ? {
					color: color?.toString() || '#a0a0a0cc'
				} : undefined
			});
			if (decoration) {
				this._navigationDecorations?.push(decoration);
				let renderedElement: HTMLElement | undefined;

				decoration.onRender(element => {
					if (!renderedElement) {
						renderedElement = element;
						element.classList.add('terminal-scroll-highlight');
						if (showOutline) {
							element.classList.add('terminal-scroll-highlight-outline');
						}
						if (i === 0) {
							element.classList.add('top');
						}
						if (i === decorationCount - 1) {
							element.classList.add('bottom');
						}
					} else {
						element.classList.add('terminal-scroll-highlight');
					}
					if (this._terminal?.element) {
						element.style.marginLeft = `-${getWindow(this._terminal.element).getComputedStyle(this._terminal.element).paddingLeft}`;
					}
				});
				// TODO: This is not efficient for a large decorationCount
				decoration.onDispose(() => { this._navigationDecorations = this._navigationDecorations?.filter(d => d !== decoration); });
				// Number picked to align with symbol highlight in the editor
				if (showOutline) {
					timeout(350).then(() => {
						if (renderedElement) {
							renderedElement.classList.remove('terminal-scroll-highlight-outline');
						}
					});
				}
			}
			consoleObservableLogger.debug(`>>> Entering toLineIndex(line=${line})`);
			consoleObservableLogger.debug(`<<< Exiting toLineIndex(line=${line})`);
		}
	}

	scrollToLine(line: number, position: ScrollPosition): void {
		consoleObservableLogger.debug(`>>> Entering scrollToLine(line=${line},position=${position})`);
		this._terminal?.scrollToLine(this.getTargetScrollLine(line, position));
		consoleObservableLogger.debug(`<<< Exiting scrollToLine(line=${line},position=${position})`);
	}

	getTargetScrollLine(line: number, position: ScrollPosition): number {
		// Middle is treated as 1/4 of the viewport's size because context below is almost always
		// more important than context above in the terminal.
		if (this._terminal && position === ScrollPosition.Middle) {
			consoleObservableLogger.debug(`>>> Entering getTargetScrollLine(line=${line},position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting getTargetScrollLine(line=${line},position=${position})`);
			return Math.max(line - Math.floor(this._terminal.rows / 4), 0);
		}
		return line;
	}

	private _isMarkerInViewport(terminal: Terminal, marker: IMarker | number) {
		consoleObservableLogger.debug(`>>> Entering _isMarkerInViewport(terminal=${terminal},marker=${marker})`);
		const viewportY = terminal.buffer.active.viewportY;
		const line = toLineIndex(marker);
		consoleObservableLogger.debug(`_isMarkerInViewport(terminal=${terminal},marker=${marker}): line → ${line}`);
		return line >= viewportY && line < viewportY + terminal.rows;
	}

	scrollToClosestMarker(startMarkerId: string, endMarkerId?: string, highlight?: boolean | undefined): void {
		const detectionCapability = this._capabilities.get(TerminalCapability.BufferMarkDetection);
		consoleObservableLogger.debug(`scrollToClosestMarker(startMarkerId=${startMarkerId},endMarkerId=${endMarkerId},highlight=${highlight}): detectionCapability → ${detectionCapability}`);
		if (!detectionCapability) {
			consoleObservableLogger.debug(`>>> Entering scrollToClosestMarker(startMarkerId=${startMarkerId},endMarkerId=${endMarkerId},highlight=${highlight})`);
			return;
		}
		const startMarker = detectionCapability.getMark(startMarkerId);
		consoleObservableLogger.debug(`scrollToClosestMarker(startMarkerId=${startMarkerId},endMarkerId=${endMarkerId},highlight=${highlight}): startMarker → ${startMarker}`);
		if (!startMarker) {
			return;
		}
		const endMarker = endMarkerId ? detectionCapability.getMark(endMarkerId) : startMarker;
		this._scrollToMarker(startMarker, ScrollPosition.Top, endMarker, { hideDecoration: !highlight });
		consoleObservableLogger.debug(`scrollToClosestMarker(startMarkerId=${startMarkerId},endMarkerId=${endMarkerId},highlight=${highlight}): endMarker → ${endMarker}`);
	}

	selectToPreviousMark(): void {
		if (!this._terminal) {
			consoleObservableLogger.debug('>>> Entering selectToPreviousMark()');
			return;
		}
		if (this._selectionStart === null) {
			this._selectionStart = this._currentMarker;
		}
		if (this._capabilities.has(TerminalCapability.CommandDetection)) {
			consoleObservableLogger.debug(`selectToPreviousMark(): this._selectionStart → ${this._selectionStart}`);
			this.scrollToPreviousMark(ScrollPosition.Middle, true, true);
		} else {
			this.scrollToPreviousMark(ScrollPosition.Middle, true, false);
		}
		selectLines(this._terminal, this._currentMarker, this._selectionStart);
	}

	selectToNextMark(): void {
		if (!this._terminal) {
			consoleObservableLogger.debug('>>> Entering selectToNextMark()');
			return;
		}
		if (this._selectionStart === null) {
			this._selectionStart = this._currentMarker;
		}
		if (this._capabilities.has(TerminalCapability.CommandDetection)) {
			consoleObservableLogger.debug(`selectToNextMark(): this._selectionStart → ${this._selectionStart}`);
			this.scrollToNextMark(ScrollPosition.Middle, true, true);
		} else {
			this.scrollToNextMark(ScrollPosition.Middle, true, false);
		}
		selectLines(this._terminal, this._currentMarker, this._selectionStart);
	}

	selectToPreviousLine(): void {
		if (!this._terminal) {
			consoleObservableLogger.debug('>>> Entering selectToPreviousLine()');
			consoleObservableLogger.debug('<<< Exiting selectToPreviousLine()');
			return;
		}
		if (this._selectionStart === null) {
			this._selectionStart = this._currentMarker;
		}
		this.scrollToPreviousLine(this._terminal, ScrollPosition.Middle, true);
		consoleObservableLogger.debug(`selectToPreviousLine(): this._selectionStart → ${this._selectionStart}`);
		selectLines(this._terminal, this._currentMarker, this._selectionStart);
	}

	selectToNextLine(): void {
		if (!this._terminal) {
			consoleObservableLogger.debug('>>> Entering selectToNextLine()');
			consoleObservableLogger.debug('<<< Exiting selectToNextLine()');
			return;
		}
		if (this._selectionStart === null) {
			this._selectionStart = this._currentMarker;
		}
		this.scrollToNextLine(this._terminal, ScrollPosition.Middle, true);
		consoleObservableLogger.debug(`selectToNextLine(): this._selectionStart → ${this._selectionStart}`);
		selectLines(this._terminal, this._currentMarker, this._selectionStart);
	}

	scrollToPreviousLine(xterm: Terminal, scrollPosition: ScrollPosition = ScrollPosition.Middle, retainSelection: boolean = false): void {
		if (!retainSelection) {
			consoleObservableLogger.debug(`>>> Entering scrollToPreviousLine(xterm=${xterm},scrollPosition=${scrollPosition},retainSelection=${retainSelection})`);
			this._selectionStart = null;
		}

		consoleObservableLogger.debug(`scrollToPreviousLine(xterm=${xterm},scrollPosition=${scrollPosition},retainSelection=${retainSelection}): this._selectionStart → ${this._selectionStart}`);
		if (this._currentMarker === Boundary.Top) {
			xterm.scrollToTop();
			return;
		}

		if (this._currentMarker === Boundary.Bottom) {
			this._currentMarker = this._registerMarkerOrThrow(xterm, this._getOffset(xterm) - 1);
		} else {
			const offset = this._getOffset(xterm);
			consoleObservableLogger.debug(`scrollToPreviousLine(xterm=${xterm},scrollPosition=${scrollPosition},retainSelection=${retainSelection}): offset → ${offset}`);
			if (this._isDisposable) {
				this._currentMarker.dispose();
			}
			this._currentMarker = this._registerMarkerOrThrow(xterm, offset - 1);
		}
		this._isDisposable = true;
		this._scrollToMarker(this._currentMarker, scrollPosition);
	}

	scrollToNextLine(xterm: Terminal, scrollPosition: ScrollPosition = ScrollPosition.Middle, retainSelection: boolean = false): void {
		if (!retainSelection) {
			consoleObservableLogger.debug(`>>> Entering scrollToNextLine(xterm=${xterm},scrollPosition=${scrollPosition},retainSelection=${retainSelection})`);
			this._selectionStart = null;
		}

		consoleObservableLogger.debug(`scrollToNextLine(xterm=${xterm},scrollPosition=${scrollPosition},retainSelection=${retainSelection}): this._selectionStart → ${this._selectionStart}`);
		if (this._currentMarker === Boundary.Bottom) {
			xterm.scrollToBottom();
			return;
		}

		if (this._currentMarker === Boundary.Top) {
			this._currentMarker = this._registerMarkerOrThrow(xterm, this._getOffset(xterm) + 1);
		} else {
			const offset = this._getOffset(xterm);
			consoleObservableLogger.debug(`scrollToNextLine(xterm=${xterm},scrollPosition=${scrollPosition},retainSelection=${retainSelection}): offset → ${offset}`);
			if (this._isDisposable) {
				this._currentMarker.dispose();
			}
			this._currentMarker = this._registerMarkerOrThrow(xterm, offset + 1);
		}
		this._isDisposable = true;
		this._scrollToMarker(this._currentMarker, scrollPosition);
		consoleObservableLogger.debug(`scrollToNextLine(xterm=${xterm},scrollPosition=${scrollPosition},retainSelection=${retainSelection}): this._isDisposable → ${this._isDisposable}`);
	}

	private _registerMarkerOrThrow(xterm: Terminal, cursorYOffset: number): IMarker {
		const marker = xterm.registerMarker(cursorYOffset);
		consoleObservableLogger.debug(`_registerMarkerOrThrow(xterm=${xterm},cursorYOffset=${cursorYOffset}): marker → ${marker}`);
		if (!marker) {
			consoleObservableLogger.debug(`>>> Entering _registerMarkerOrThrow(xterm=${xterm},cursorYOffset=${cursorYOffset})`);
		consoleObservableLogger.debug(`<<< Exiting _registerMarkerOrThrow(xterm=${xterm},cursorYOffset=${cursorYOffset})`);
			throw new Error(`Could not create marker for ${cursorYOffset}`);
		}
		return marker;
	}

	private _getOffset(xterm: Terminal): number {
		if (this._currentMarker === Boundary.Bottom) {
			consoleObservableLogger.debug(`>>> Entering _getOffset(xterm=${xterm})`);
			consoleObservableLogger.debug(`<<< Exiting _getOffset(xterm=${xterm})`);
			return 0;
		} else if (this._currentMarker === Boundary.Top) {
			return 0 - (xterm.buffer.active.baseY + xterm.buffer.active.cursorY);
		} else {
			let offset = getLine(xterm, this._currentMarker);
			offset -= xterm.buffer.active.baseY + xterm.buffer.active.cursorY;
			consoleObservableLogger.debug(`_getOffset(xterm=${xterm}): offset → ${offset}`);
			return offset;
		}
	}

	private _findPreviousMarker(skipEmptyCommands: boolean = false): number {
		if (this._currentMarker === Boundary.Top) {
			consoleObservableLogger.debug(`>>> Entering _findPreviousMarker(skipEmptyCommands=${skipEmptyCommands})`);
			consoleObservableLogger.debug(`<<< Exiting _findPreviousMarker(skipEmptyCommands=${skipEmptyCommands})`);
			return 0;
		} else if (this._currentMarker === Boundary.Bottom) {
			return this._getMarkers(skipEmptyCommands).length - 1;
		}

		let i;
		for (i = this._getMarkers(skipEmptyCommands).length - 1; i >= 0; i--) {
			if (this._getMarkers(skipEmptyCommands)[i].line < this._currentMarker.line) {
				return i;
			}
		}

		return -1;
	}

	private _findNextMarker(skipEmptyCommands: boolean = false): number {
		if (this._currentMarker === Boundary.Top) {
			consoleObservableLogger.debug(`>>> Entering _findNextMarker(skipEmptyCommands=${skipEmptyCommands})`);
			consoleObservableLogger.debug(`<<< Exiting _findNextMarker(skipEmptyCommands=${skipEmptyCommands})`);
			return 0;
		} else if (this._currentMarker === Boundary.Bottom) {
			return this._getMarkers(skipEmptyCommands).length - 1;
		}

		let i;
		for (i = 0; i < this._getMarkers(skipEmptyCommands).length; i++) {
			if (this._getMarkers(skipEmptyCommands)[i].line > this._currentMarker.line) {
				return i;
			}
		}

		return this._getMarkers(skipEmptyCommands).length;
	}
}

export function getLine(xterm: Terminal, marker: IMarker | Boundary): number {
	// Use the _second last_ row as the last row is likely the prompt
	if (marker === Boundary.Bottom) {
		consoleObservableLogger.debug(`>>> Entering getLine(xterm=${xterm},marker=${marker})`);
		consoleObservableLogger.debug(`<<< Exiting getLine(xterm=${xterm},marker=${marker})`);
		return xterm.buffer.active.baseY + xterm.rows - 1;
	}

	if (marker === Boundary.Top) {
		return 0;
	}

	return marker.line;
}

export function selectLines(xterm: Terminal, start: IMarker | Boundary, end: IMarker | Boundary | null): void {
	if (end === null) {
		consoleObservableLogger.debug(`>>> Entering selectLines(xterm=${xterm},start=${start},end=${end})`);
		consoleObservableLogger.debug(`<<< Exiting selectLines(xterm=${xterm},start=${start},end=${end})`);
		end = Boundary.Bottom;
	}

	let startLine = getLine(xterm, start);
	consoleObservableLogger.debug(`selectLines(xterm=${xterm},start=${start},end=${end}): startLine → ${startLine}`);
	let endLine = getLine(xterm, end);
	consoleObservableLogger.debug(`selectLines(xterm=${xterm},start=${start},end=${end}): endLine → ${endLine}`);

	if (startLine > endLine) {
		const temp = startLine;
		startLine = endLine;
		endLine = temp;
	}

	// Subtract a line as the marker is on the line the command run, we do not want the next
	// command in the selection for the current command
	endLine -= 1;

	xterm.selectLines(startLine, endLine);
}

function isMarker(value: IMarker | number): value is IMarker {
	consoleObservableLogger.debug(`>>> Entering isMarker(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isMarker(value=${value})`);
	return typeof value !== 'number';
}

function toLineIndex(line: IMarker | number): number {
	consoleObservableLogger.debug(`>>> Entering toLineIndex(line=${line})`);
	consoleObservableLogger.debug(`<<< Exiting toLineIndex(line=${line})`);
	return isMarker(line) ? line.line : line;
}
