/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { type IEditorOptions } from '../../../../editor/common/config/editorOptions.js';
import { EDITOR_FONT_DEFAULTS } from '../../../../editor/common/config/fontInfo.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ITerminalConfigurationService, LinuxDistro } from './terminal.js';
import type { IXtermCore } from './xterm-private.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { DEFAULT_BOLD_FONT_WEIGHT, DEFAULT_COMMANDS_TO_SKIP_SHELL, DEFAULT_FONT_WEIGHT, DEFAULT_LETTER_SPACING, DEFAULT_LINE_HEIGHT, FontWeight, ITerminalConfiguration, MAXIMUM_FONT_WEIGHT, MINIMUM_FONT_WEIGHT, MINIMUM_LETTER_SPACING, TERMINAL_CONFIG_SECTION, type ITerminalFont } from '../common/terminal.js';
import { isMacintosh } from '../../../../base/common/platform.js';
import { TerminalLocation, TerminalLocationConfigValue } from '../../../../platform/terminal/common/terminal.js';
import { isString } from '../../../../base/common/types.js';
import { clamp } from '../../../../base/common/numbers.js';

// #region TerminalConfigurationService

export class TerminalConfigurationService extends Disposable implements ITerminalConfigurationService {
	declare _serviceBrand: undefined;

	protected _fontMetrics: TerminalFontMetrics;
	private _skipTerminalCommands: ReadonlySet<string> = new Set(DEFAULT_COMMANDS_TO_SKIP_SHELL);

	protected _config!: Readonly<ITerminalConfiguration>;
	get config() { return this._config; }

	get defaultLocation(): TerminalLocation {
		if (this.config.defaultLocation === TerminalLocationConfigValue.Editor) {
			return TerminalLocation.Editor;
		}
		return TerminalLocation.Panel;
	}

	private readonly _onConfigChanged = this._register(new Emitter<void>());
	get onConfigChanged(): Event<void> { return this._onConfigChanged.event; }

	constructor(
		@IConfigurationService private readonly _configurationService: IConfigurationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_configurationService=${_configurationService})`);

		this._fontMetrics = this._register(new TerminalFontMetrics(this, this._configurationService));

		this._register(Event.runAndSubscribe(this._configurationService.onDidChangeConfiguration, e => {
			if (!e || e.affectsConfiguration(TERMINAL_CONFIG_SECTION)) {
				this._updateConfig();
				consoleObservableLogger.debug(`<<< Exiting constructor(_configurationService=${_configurationService})`);
			}
		}));
	}

	setPanelContainer(panelContainer: HTMLElement): void { return this._fontMetrics.setPanelContainer(panelContainer); }
	configFontIsMonospace(): boolean { return this._fontMetrics.configFontIsMonospace(); }
	getFont(w: Window, xtermCore?: IXtermCore, excludeDimensions?: boolean): ITerminalFont { return this._fontMetrics.getFont(w, xtermCore, excludeDimensions); }
	shouldCommandSkipShell(commandId: string): boolean { return this._skipTerminalCommands.has(commandId); }

	private _updateConfig(): void {
		const configValues = { ...this._configurationService.getValue<ITerminalConfiguration>(TERMINAL_CONFIG_SECTION) };
		consoleObservableLogger.debug(`_updateConfig(): configValues → ${configValues}`);
		configValues.fontWeight = this._normalizeFontWeight(configValues.fontWeight, DEFAULT_FONT_WEIGHT);
		configValues.fontWeightBold = this._normalizeFontWeight(configValues.fontWeightBold, DEFAULT_BOLD_FONT_WEIGHT);
		this._config = configValues;
		const skipTerminalCommands = new Set(DEFAULT_COMMANDS_TO_SKIP_SHELL);
		consoleObservableLogger.debug(`_updateConfig(): this._config → ${this._config}`);
		consoleObservableLogger.debug(`_updateConfig(): skipTerminalCommands → ${skipTerminalCommands}`);
		consoleObservableLogger.debug('>>> Entering _updateConfig()');
		const commandsToSkipShell = configValues.commandsToSkipShell ?? [];
		for (let i = 0; i < commandsToSkipShell.length; i++) {
			const command = commandsToSkipShell[i];
			if (command[0] === '-') {
				skipTerminalCommands.delete(command.slice(1));
				continue;
			}
			skipTerminalCommands.add(command);
		}
		this._skipTerminalCommands = skipTerminalCommands;
		this._onConfigChanged.fire();
	}

	private _normalizeFontWeight(input: FontWeight, defaultWeight: FontWeight): FontWeight {
		if (input === 'normal' || input === 'bold') {
			consoleObservableLogger.debug(`>>> Entering _normalizeFontWeight(input=${input},defaultWeight=${defaultWeight})`);
		consoleObservableLogger.debug(`<<< Exiting _normalizeFontWeight(input=${input},defaultWeight=${defaultWeight})`);
			return input;
		}
		return clampInt(input, MINIMUM_FONT_WEIGHT, MAXIMUM_FONT_WEIGHT, defaultWeight);
	}
}

// #endregion TerminalConfigurationService

// #region TerminalFontMetrics

const enum FontConstants {
	MinimumFontSize = 6,
	MaximumFontSize = 100,
}

export class TerminalFontMetrics extends Disposable {
	private _panelContainer: HTMLElement | undefined;
	private _charMeasureElement: HTMLElement | undefined;
	private _lastFontMeasurement: ITerminalFont | undefined;

	linuxDistro: LinuxDistro = LinuxDistro.Unknown;

	constructor(
		private readonly _terminalConfigurationService: ITerminalConfigurationService,
		private readonly _configurationService: IConfigurationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_terminalConfigurationService=${_terminalConfigurationService},_configurationService=${_configurationService})`);
		this._register(toDisposable(() => this._charMeasureElement?.remove()));
	}

	setPanelContainer(panelContainer: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering setPanelContainer(panelContainer=${panelContainer})`);
		this._panelContainer = panelContainer;
		consoleObservableLogger.debug(`<<< Exiting setPanelContainer(panelContainer=${panelContainer})`);
	}

	configFontIsMonospace(): boolean {
		const fontSize = 15;
		const fontFamily = this._terminalConfigurationService.config.fontFamily || this._configurationService.getValue<IEditorOptions>('editor').fontFamily || EDITOR_FONT_DEFAULTS.fontFamily;
		consoleObservableLogger.debug(`configFontIsMonospace(): fontFamily → ${fontFamily}`);
		const iRect = this._getBoundingRectFor('i', fontFamily, fontSize);
		consoleObservableLogger.debug(`configFontIsMonospace(): iRect → ${iRect}`);
		const wRect = this._getBoundingRectFor('w', fontFamily, fontSize);
		consoleObservableLogger.debug(`configFontIsMonospace(): wRect → ${wRect}`);

		// Check for invalid bounds, there is no reason to believe the font is not monospace
		if (!iRect || !wRect || !iRect.width || !wRect.width) {
			consoleObservableLogger.debug('>>> Entering configFontIsMonospace()');
		consoleObservableLogger.debug('<<< Exiting configFontIsMonospace()');
			return true;
		}

		return iRect.width === wRect.width;
	}

	/**
	 * Gets the font information based on the terminal.integrated.fontFamily
	 * terminal.integrated.fontSize, terminal.integrated.lineHeight configuration properties
	 */
	getFont(w: Window, xtermCore?: IXtermCore, excludeDimensions?: boolean): ITerminalFont {
		const editorConfig = this._configurationService.getValue<IEditorOptions>('editor');
		consoleObservableLogger.debug(`getFont(w=${w},xtermCore=${xtermCore},excludeDimensions=${excludeDimensions}): editorConfig → ${editorConfig}`);

		let fontFamily = this._terminalConfigurationService.config.fontFamily || editorConfig.fontFamily || EDITOR_FONT_DEFAULTS.fontFamily || 'monospace';
		consoleObservableLogger.debug(`getFont(w=${w},xtermCore=${xtermCore},excludeDimensions=${excludeDimensions}): fontFamily → ${fontFamily}`);
		let fontSize = clampInt(this._terminalConfigurationService.config.fontSize, FontConstants.MinimumFontSize, FontConstants.MaximumFontSize, EDITOR_FONT_DEFAULTS.fontSize);
		consoleObservableLogger.debug(`getFont(w=${w},xtermCore=${xtermCore},excludeDimensions=${excludeDimensions}): fontSize → ${fontSize}`);

		// Work around bad font on Fedora/Ubuntu
		if (!this._terminalConfigurationService.config.fontFamily) {
			consoleObservableLogger.debug(`>>> Entering getFont(w=${w},xtermCore=${xtermCore},excludeDimensions=${excludeDimensions})`);
			if (this.linuxDistro === LinuxDistro.Fedora) {
				fontFamily = '\'DejaVu Sans Mono\'';
			}
			if (this.linuxDistro === LinuxDistro.Ubuntu) {
				fontFamily = '\'Ubuntu Mono\'';

				// Ubuntu mono is somehow smaller, so set fontSize a bit larger to get the same perceived size.
				fontSize = clampInt(fontSize + 2, FontConstants.MinimumFontSize, FontConstants.MaximumFontSize, EDITOR_FONT_DEFAULTS.fontSize);
			consoleObservableLogger.debug(`<<< Exiting getFont(w=${w},xtermCore=${xtermCore},excludeDimensions=${excludeDimensions})`);
			}
		}

		// Always fallback to monospace, otherwise a proportional font may become the default
		fontFamily += ', monospace';

		// Always fallback to AppleBraille on macOS, otherwise braille will render with filled and
		// empty circles in all 8 positions, instead of just filled circles
		// See https://github.com/microsoft/vscode/issues/174521
		if (isMacintosh) {
			fontFamily += ', AppleBraille';
		}

		const letterSpacing = this._terminalConfigurationService.config.letterSpacing ? Math.max(Math.floor(this._terminalConfigurationService.config.letterSpacing), MINIMUM_LETTER_SPACING) : DEFAULT_LETTER_SPACING;
		consoleObservableLogger.debug(`getFont(w=${w},xtermCore=${xtermCore},excludeDimensions=${excludeDimensions}): letterSpacing → ${letterSpacing}`);
		const lineHeight = this._terminalConfigurationService.config.lineHeight ? Math.max(this._terminalConfigurationService.config.lineHeight, 1) : DEFAULT_LINE_HEIGHT;
		consoleObservableLogger.debug(`getFont(w=${w},xtermCore=${xtermCore},excludeDimensions=${excludeDimensions}): lineHeight → ${lineHeight}`);

		if (excludeDimensions) {
			return {
				fontFamily,
				fontSize,
				letterSpacing,
				lineHeight
			};
		}

		// Get the character dimensions from xterm if it's available
		if (xtermCore?._renderService?._renderer.value) {
			const cellDims = xtermCore._renderService.dimensions.css.cell;
			if (cellDims?.width && cellDims?.height) {
				return {
					fontFamily,
					fontSize,
					letterSpacing,
					lineHeight,
					charHeight: cellDims.height / lineHeight,
					charWidth: cellDims.width - Math.round(letterSpacing) / w.devicePixelRatio
				};
			}
		}

		// Fall back to measuring the font ourselves
		return this._measureFont(w, fontFamily, fontSize, letterSpacing, lineHeight);
	}

	private _createCharMeasureElementIfNecessary(): HTMLElement {
		if (!this._panelContainer) {
			consoleObservableLogger.debug('>>> Entering _createCharMeasureElementIfNecessary()');
			throw new Error('Cannot measure element when terminal is not attached');
		}
		// Create charMeasureElement if it hasn't been created or if it was orphaned by its parent
		if (!this._charMeasureElement || !this._charMeasureElement.parentElement) {
			this._charMeasureElement = document.createElement('div');
			this._panelContainer.appendChild(this._charMeasureElement);
		}
		return this._charMeasureElement;
	}

	private _getBoundingRectFor(char: string, fontFamily: string, fontSize: number): ClientRect | DOMRect | undefined {
		consoleObservableLogger.debug(`>>> Entering _getBoundingRectFor(char=${char},fontFamily=${fontFamily},fontSize=${fontSize})`);
		let charMeasureElement: HTMLElement;
		try {
			charMeasureElement = this._createCharMeasureElementIfNecessary();
		} catch {
			consoleObservableLogger.error(`Exception in _getBoundingRectFor(char=${char},fontFamily=${fontFamily},fontSize=${fontSize}): (no error binding)`);
			return undefined;
		}
		const style = charMeasureElement.style;
		style.display = 'inline-block';
		consoleObservableLogger.debug(`_getBoundingRectFor(char=${char},fontFamily=${fontFamily},fontSize=${fontSize}): style.display → ${style.display}`);
		consoleObservableLogger.debug(`_getBoundingRectFor(char=${char},fontFamily=${fontFamily},fontSize=${fontSize}): style.fontFamily → ${style.fontFamily}`);
		consoleObservableLogger.debug(`_getBoundingRectFor(char=${char},fontFamily=${fontFamily},fontSize=${fontSize}): style.fontSize → ${style.fontSize}`);
		consoleObservableLogger.debug(`_getBoundingRectFor(char=${char},fontFamily=${fontFamily},fontSize=${fontSize}): style.lineHeight → ${style.lineHeight}`);
		consoleObservableLogger.debug(`_getBoundingRectFor(char=${char},fontFamily=${fontFamily},fontSize=${fontSize}): charMeasureElement.innerText → ${charMeasureElement.innerText}`);
		style.fontFamily = fontFamily;
		style.fontSize = fontSize + 'px';
		style.lineHeight = 'normal';
		charMeasureElement.innerText = char;
		const rect = charMeasureElement.getBoundingClientRect();
		consoleObservableLogger.debug(`_getBoundingRectFor(char=${char},fontFamily=${fontFamily},fontSize=${fontSize}): rect → ${rect}`);
		style.display = 'none';

		consoleObservableLogger.debug(`<<< Exiting _getBoundingRectFor(char=${char},fontFamily=${fontFamily},fontSize=${fontSize})`);
		return rect;
	}

	private _measureFont(w: Window, fontFamily: string, fontSize: number, letterSpacing: number, lineHeight: number): ITerminalFont {
		const rect = this._getBoundingRectFor('X', fontFamily, fontSize);
		consoleObservableLogger.debug(`_measureFont(w=${w},fontFamily=${fontFamily},fontSize=${fontSize},letterSpacing=${letterSpacing},lineHeight=${lineHeight}): rect → ${rect}`);

		// Bounding client rect was invalid, use last font measurement if available.
		if (this._lastFontMeasurement && (!rect || !rect.width || !rect.height)) {
			consoleObservableLogger.debug(`>>> Entering _measureFont(w=${w},fontFamily=${fontFamily},fontSize=${fontSize},letterSpacing=${letterSpacing},lineHeight=${lineHeight})`);
			consoleObservableLogger.debug(`<<< Exiting _measureFont(w=${w},fontFamily=${fontFamily},fontSize=${fontSize},letterSpacing=${letterSpacing},lineHeight=${lineHeight})`);
			return this._lastFontMeasurement;
		}

		this._lastFontMeasurement = {
			fontFamily,
			fontSize,
			letterSpacing,
			lineHeight,
			charWidth: 0,
			charHeight: 0
		};

		consoleObservableLogger.debug(`_measureFont(w=${w},fontFamily=${fontFamily},fontSize=${fontSize},letterSpacing=${letterSpacing},lineHeight=${lineHeight}): this._lastFontMeasurement → ${this._lastFontMeasurement}`);
		if (rect && rect.width && rect.height) {
			this._lastFontMeasurement.charHeight = Math.ceil(rect.height);
			// Char width is calculated differently for DOM and the other renderer types. Refer to
			// how each renderer updates their dimensions in xterm.js
			if (this._terminalConfigurationService.config.gpuAcceleration === 'off') {
				this._lastFontMeasurement.charWidth = rect.width;
			} else {
				const deviceCharWidth = Math.floor(rect.width * w.devicePixelRatio);
				consoleObservableLogger.debug(`_measureFont(w=${w},fontFamily=${fontFamily},fontSize=${fontSize},letterSpacing=${letterSpacing},lineHeight=${lineHeight}): deviceCharWidth → ${deviceCharWidth}`);
				const deviceCellWidth = deviceCharWidth + Math.round(letterSpacing);
				consoleObservableLogger.debug(`_measureFont(w=${w},fontFamily=${fontFamily},fontSize=${fontSize},letterSpacing=${letterSpacing},lineHeight=${lineHeight}): deviceCellWidth → ${deviceCellWidth}`);
				const cssCellWidth = deviceCellWidth / w.devicePixelRatio;
				this._lastFontMeasurement.charWidth = cssCellWidth - Math.round(letterSpacing) / w.devicePixelRatio;
			}
		}

		return this._lastFontMeasurement;
	}
}

// #endregion TerminalFontMetrics

// #region Utils

function clampInt<T>(source: string | number, minimum: number, maximum: number, fallback: T): number | T {
	if (source === null || source === undefined) {
		return fallback;
	}
	const r = isString(source) ? parseInt(source, 10) : source;
	if (isNaN(r)) {
		return fallback;
	}
	return clamp(r, minimum, maximum);
}
// #endregion Utils
