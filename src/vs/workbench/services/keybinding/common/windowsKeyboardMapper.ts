consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CharCode } from '../../../../base/common/charCode.js';
import { KeyCode, KeyCodeUtils, IMMUTABLE_CODE_TO_KEY_CODE, ScanCode, ScanCodeUtils, NATIVE_WINDOWS_KEY_CODE_TO_KEY_CODE } from '../../../../base/common/keyCodes.js';
import { ResolvedKeybinding, KeyCodeChord, SingleModifierChord, ScanCodeChord, Keybinding, Chord } from '../../../../base/common/keybindings.js';
import { UILabelProvider } from '../../../../base/common/keybindingLabels.js';
import { OperatingSystem } from '../../../../base/common/platform.js';
import { IKeyboardEvent } from '../../../../platform/keybinding/common/keybinding.js';
import { IKeyboardMapper } from '../../../../platform/keyboardLayout/common/keyboardMapper.js';
import { BaseResolvedKeybinding } from '../../../../platform/keybinding/common/baseResolvedKeybinding.js';
import { toEmptyArrayIfContainsNull } from '../../../../platform/keybinding/common/resolvedKeybindingItem.js';
import { IWindowsKeyboardMapping } from '../../../../platform/keyboardLayout/common/keyboardLayout.js';

const LOG = false;
function log(str: string): void {
	if (LOG) {
		consoleObservableLogger.debug(`>>> Entering log(str=${str})`);
		console.info(str);
		consoleObservableLogger.debug(`<<< Exiting log(str=${str})`);
	}
}


export interface IScanCodeMapping {
	scanCode: ScanCode;
	keyCode: KeyCode;
	value: string;
	withShift: string;
	withAltGr: string;
	withShiftAltGr: string;
}

export class WindowsNativeResolvedKeybinding extends BaseResolvedKeybinding<KeyCodeChord> {

	private readonly _mapper: WindowsKeyboardMapper;

	constructor(mapper: WindowsKeyboardMapper, chords: KeyCodeChord[]) {
		super(OperatingSystem.Windows, chords);
		consoleObservableLogger.debug(`>>> Entering constructor(mapper=${mapper},chords=${chords})`);
		this._mapper = mapper;
		consoleObservableLogger.debug(`constructor(mapper=${mapper},chords=${chords}): this._mapper → ${this._mapper}`);
	}

	protected _getLabel(chord: KeyCodeChord): string | null {
		if (chord.isDuplicateModifierCase()) {
			consoleObservableLogger.debug(`>>> Entering _getLabel(chord=${chord})`);
		consoleObservableLogger.debug(`<<< Exiting _getLabel(chord=${chord})`);
			return '';
		}
		return this._mapper.getUILabelForKeyCode(chord.keyCode);
	}

	private _getUSLabelForKeybinding(chord: KeyCodeChord): string | null {
		if (chord.isDuplicateModifierCase()) {
			consoleObservableLogger.debug(`>>> Entering _getUSLabelForKeybinding(chord=${chord})`);
		consoleObservableLogger.debug(`<<< Exiting _getUSLabelForKeybinding(chord=${chord})`);
			return '';
		}
		return KeyCodeUtils.toString(chord.keyCode);
	}

	public getUSLabel(): string | null {
		consoleObservableLogger.debug('>>> Entering getUSLabel()');
		consoleObservableLogger.debug('<<< Exiting getUSLabel()');
		return UILabelProvider.toLabel(this._os, this._chords, (keybinding) => this._getUSLabelForKeybinding(keybinding));
	}

	protected _getAriaLabel(chord: KeyCodeChord): string | null {
		if (chord.isDuplicateModifierCase()) {
			consoleObservableLogger.debug(`>>> Entering _getAriaLabel(chord=${chord})`);
		consoleObservableLogger.debug(`<<< Exiting _getAriaLabel(chord=${chord})`);
			return '';
		}
		return this._mapper.getAriaLabelForKeyCode(chord.keyCode);
	}

	protected _getElectronAccelerator(chord: KeyCodeChord): string | null {
		consoleObservableLogger.debug(`>>> Entering _getElectronAccelerator(chord=${chord})`);
		consoleObservableLogger.debug(`<<< Exiting _getElectronAccelerator(chord=${chord})`);
		return this._mapper.getElectronAcceleratorForKeyBinding(chord);
	}

	protected _getUserSettingsLabel(chord: KeyCodeChord): string | null {
		if (chord.isDuplicateModifierCase()) {
			consoleObservableLogger.debug(`>>> Entering _getUserSettingsLabel(chord=${chord})`);
			consoleObservableLogger.debug(`<<< Exiting _getUserSettingsLabel(chord=${chord})`);
			return '';
		}
		const result = this._mapper.getUserSettingsLabelForKeyCode(chord.keyCode);
		return (result ? result.toLowerCase() : result);
	}

	protected _isWYSIWYG(chord: KeyCodeChord): boolean {
		consoleObservableLogger.debug(`>>> Entering _isWYSIWYG(chord=${chord})`);
		consoleObservableLogger.debug(`<<< Exiting _isWYSIWYG(chord=${chord})`);
		return this.__isWYSIWYG(chord.keyCode);
	}

	private __isWYSIWYG(keyCode: KeyCode): boolean {
		if (
			keyCode === KeyCode.LeftArrow
			|| keyCode === KeyCode.UpArrow
			|| keyCode === KeyCode.RightArrow
			|| keyCode === KeyCode.DownArrow
		) {
			consoleObservableLogger.debug(`>>> Entering __isWYSIWYG(keyCode=${keyCode})`);
			consoleObservableLogger.debug(`<<< Exiting __isWYSIWYG(keyCode=${keyCode})`);
			return true;
		}
		const ariaLabel = this._mapper.getAriaLabelForKeyCode(keyCode);
		const userSettingsLabel = this._mapper.getUserSettingsLabelForKeyCode(keyCode);
		consoleObservableLogger.debug(`__isWYSIWYG(keyCode=${keyCode}): ariaLabel → ${ariaLabel}`);
		return (ariaLabel === userSettingsLabel);
	}

	protected _getChordDispatch(chord: KeyCodeChord): string | null {
		if (chord.isModifierKey()) {
			consoleObservableLogger.debug(`>>> Entering _getChordDispatch(chord=${chord})`);
			consoleObservableLogger.debug(`<<< Exiting _getChordDispatch(chord=${chord})`);
			return null;
		}
		let result = '';
		consoleObservableLogger.debug(`_getChordDispatch(chord=${chord}): result → ${result}`);

		if (chord.ctrlKey) {
			result += 'ctrl+';
		}
		if (chord.shiftKey) {
			result += 'shift+';
		}
		if (chord.altKey) {
			result += 'alt+';
		}
		if (chord.metaKey) {
			result += 'meta+';
		}
		result += KeyCodeUtils.toString(chord.keyCode);

		return result;
	}

	protected _getSingleModifierChordDispatch(chord: KeyCodeChord): SingleModifierChord | null {
		if (chord.keyCode === KeyCode.Ctrl && !chord.shiftKey && !chord.altKey && !chord.metaKey) {
			consoleObservableLogger.debug(`>>> Entering _getSingleModifierChordDispatch(chord=${chord})`);
			consoleObservableLogger.debug(`<<< Exiting _getSingleModifierChordDispatch(chord=${chord})`);
			return 'ctrl';
		}
		if (chord.keyCode === KeyCode.Shift && !chord.ctrlKey && !chord.altKey && !chord.metaKey) {
			return 'shift';
		}
		if (chord.keyCode === KeyCode.Alt && !chord.ctrlKey && !chord.shiftKey && !chord.metaKey) {
			return 'alt';
		}
		if (chord.keyCode === KeyCode.Meta && !chord.ctrlKey && !chord.shiftKey && !chord.altKey) {
			return 'meta';
		}
		return null;
	}

	private static getProducedCharCode(chord: ScanCodeChord, mapping: IScanCodeMapping): string | null {
		if (!mapping) {
			return null;
		}
		if (chord.ctrlKey && chord.shiftKey && chord.altKey) {
			return mapping.withShiftAltGr;
		}
		if (chord.ctrlKey && chord.altKey) {
			return mapping.withAltGr;
		}
		if (chord.shiftKey) {
			return mapping.withShift;
		}
		return mapping.value;
	}

	public static getProducedChar(chord: ScanCodeChord, mapping: IScanCodeMapping): string {
		const char = this.getProducedCharCode(chord, mapping);
		if (char === null || char.length === 0) {
			return ' --- ';
		}
		return '  ' + char + '  ';
	}
}

export class WindowsKeyboardMapper implements IKeyboardMapper {

	private readonly _codeInfo: IScanCodeMapping[];
	private readonly _scanCodeToKeyCode: KeyCode[];
	private readonly _keyCodeToLabel: Array<string | null> = [];
	private readonly _keyCodeExists: boolean[];

	constructor(
		private readonly _isUSStandard: boolean,
		rawMappings: IWindowsKeyboardMapping,
		private readonly _mapAltGrToCtrlAlt: boolean
	) {
		this._scanCodeToKeyCode = [];
		this._keyCodeToLabel = [];
		this._keyCodeExists = [];
		this._keyCodeToLabel[KeyCode.Unknown] = KeyCodeUtils.toString(KeyCode.Unknown);

		for (let scanCode = ScanCode.None; scanCode < ScanCode.MAX_VALUE; scanCode++) {
			const immutableKeyCode = IMMUTABLE_CODE_TO_KEY_CODE[scanCode];
			if (immutableKeyCode !== KeyCode.DependsOnKbLayout) {
				this._scanCodeToKeyCode[scanCode] = immutableKeyCode;
				this._keyCodeToLabel[immutableKeyCode] = KeyCodeUtils.toString(immutableKeyCode);
				this._keyCodeExists[immutableKeyCode] = true;
			}
		}

		const producesLetter: boolean[] = [];
		let producesLetters = false;

		this._codeInfo = [];
		for (const strCode in rawMappings) {
			if (rawMappings.hasOwnProperty(strCode)) {
				const scanCode = ScanCodeUtils.toEnum(strCode);
				if (scanCode === ScanCode.None) {
					log(`Unknown scanCode ${strCode} in mapping.`);
					continue;
				}
				const rawMapping = rawMappings[strCode];

				const immutableKeyCode = IMMUTABLE_CODE_TO_KEY_CODE[scanCode];
				if (immutableKeyCode !== KeyCode.DependsOnKbLayout) {
					const keyCode = NATIVE_WINDOWS_KEY_CODE_TO_KEY_CODE[rawMapping.vkey] || KeyCode.Unknown;
					if (keyCode === KeyCode.Unknown || immutableKeyCode === keyCode) {
						continue;
					}
					if (scanCode !== ScanCode.NumpadComma) {
						// Looks like ScanCode.NumpadComma doesn't always map to KeyCode.NUMPAD_SEPARATOR
						// e.g. on POR - PTB
						continue;
					}
				}

				const value = rawMapping.value;
				const withShift = rawMapping.withShift;
				const withAltGr = rawMapping.withAltGr;
				const withShiftAltGr = rawMapping.withShiftAltGr;
				const keyCode = NATIVE_WINDOWS_KEY_CODE_TO_KEY_CODE[rawMapping.vkey] || KeyCode.Unknown;

				const mapping: IScanCodeMapping = {
					scanCode: scanCode,
					keyCode: keyCode,
					value: value,
					withShift: withShift,
					withAltGr: withAltGr,
					withShiftAltGr: withShiftAltGr,
				};
				this._codeInfo[scanCode] = mapping;
				this._scanCodeToKeyCode[scanCode] = keyCode;

				if (keyCode === KeyCode.Unknown) {
					continue;
				}
				this._keyCodeExists[keyCode] = true;

				if (value.length === 0) {
					// This key does not produce strings
					this._keyCodeToLabel[keyCode] = null;
				}

				else if (value.length > 1) {
					// This key produces a letter representable with multiple UTF-16 code units.
					this._keyCodeToLabel[keyCode] = value;
				}

				else {
					const charCode = value.charCodeAt(0);

					if (charCode >= CharCode.a && charCode <= CharCode.z) {
						const upperCaseValue = CharCode.A + (charCode - CharCode.a);
						producesLetter[upperCaseValue] = true;
						producesLetters = true;
						this._keyCodeToLabel[keyCode] = String.fromCharCode(CharCode.A + (charCode - CharCode.a));
					}

					else if (charCode >= CharCode.A && charCode <= CharCode.Z) {
						producesLetter[charCode] = true;
						producesLetters = true;
						this._keyCodeToLabel[keyCode] = value;
					}

					else {
						this._keyCodeToLabel[keyCode] = value;
					}
				}
			}
		}

		// Handle keyboard layouts where latin characters are not produced e.g. Cyrillic
		const _registerLetterIfMissing = (charCode: CharCode, keyCode: KeyCode): void => {
			if (!producesLetter[charCode]) {
				this._keyCodeToLabel[keyCode] = String.fromCharCode(charCode);
			}
			consoleObservableLogger.debug(`<<< Exiting _registerLetterIfMissing(charCode=${charCode},keyCode=${keyCode})`);
		};
		_registerLetterIfMissing(CharCode.A, KeyCode.KeyA);
		_registerLetterIfMissing(CharCode.B, KeyCode.KeyB);
		_registerLetterIfMissing(CharCode.C, KeyCode.KeyC);
		_registerLetterIfMissing(CharCode.D, KeyCode.KeyD);
		_registerLetterIfMissing(CharCode.E, KeyCode.KeyE);
		_registerLetterIfMissing(CharCode.F, KeyCode.KeyF);
		_registerLetterIfMissing(CharCode.G, KeyCode.KeyG);
		_registerLetterIfMissing(CharCode.H, KeyCode.KeyH);
		_registerLetterIfMissing(CharCode.I, KeyCode.KeyI);
		_registerLetterIfMissing(CharCode.J, KeyCode.KeyJ);
		_registerLetterIfMissing(CharCode.K, KeyCode.KeyK);
		_registerLetterIfMissing(CharCode.L, KeyCode.KeyL);
		_registerLetterIfMissing(CharCode.M, KeyCode.KeyM);
		_registerLetterIfMissing(CharCode.N, KeyCode.KeyN);
		_registerLetterIfMissing(CharCode.O, KeyCode.KeyO);
		_registerLetterIfMissing(CharCode.P, KeyCode.KeyP);
		_registerLetterIfMissing(CharCode.Q, KeyCode.KeyQ);
		_registerLetterIfMissing(CharCode.R, KeyCode.KeyR);
		_registerLetterIfMissing(CharCode.S, KeyCode.KeyS);
		_registerLetterIfMissing(CharCode.T, KeyCode.KeyT);
		_registerLetterIfMissing(CharCode.U, KeyCode.KeyU);
		_registerLetterIfMissing(CharCode.V, KeyCode.KeyV);
		_registerLetterIfMissing(CharCode.W, KeyCode.KeyW);
		_registerLetterIfMissing(CharCode.X, KeyCode.KeyX);
		_registerLetterIfMissing(CharCode.Y, KeyCode.KeyY);
		_registerLetterIfMissing(CharCode.Z, KeyCode.KeyZ);

		if (!producesLetters) {
			// Since this keyboard layout produces no latin letters at all, most of the UI will use the
			// US kb layout equivalent for UI labels, so also try to render other keys with the US labels
			// for consistency...
			const _registerLabel = (keyCode: KeyCode, charCode: CharCode): void => {
				// const existingLabel = this._keyCodeToLabel[keyCode];
				// const existingCharCode = (existingLabel ? existingLabel.charCodeAt(0) : CharCode.Null);
				// if (existingCharCode < 32 || existingCharCode > 126) {
				this._keyCodeToLabel[keyCode] = String.fromCharCode(charCode);
				// }
				consoleObservableLogger.debug(`<<< Exiting _registerLabel(keyCode=${keyCode},charCode=${charCode})`);
			};
			_registerLabel(KeyCode.Semicolon, CharCode.Semicolon);
			_registerLabel(KeyCode.Equal, CharCode.Equals);
			_registerLabel(KeyCode.Comma, CharCode.Comma);
			_registerLabel(KeyCode.Minus, CharCode.Dash);
			_registerLabel(KeyCode.Period, CharCode.Period);
			_registerLabel(KeyCode.Slash, CharCode.Slash);
			_registerLabel(KeyCode.Backquote, CharCode.BackTick);
			_registerLabel(KeyCode.BracketLeft, CharCode.OpenSquareBracket);
			_registerLabel(KeyCode.Backslash, CharCode.Backslash);
			_registerLabel(KeyCode.BracketRight, CharCode.CloseSquareBracket);
			_registerLabel(KeyCode.Quote, CharCode.SingleQuote);
		}
	}

	public dumpDebugInfo(): string {
		const result: string[] = [];

		const immutableSamples = [
			ScanCode.ArrowUp,
			ScanCode.Numpad0
		];

		let cnt = 0;
		result.push(`-----------------------------------------------------------------------------------------------------------------------------------------`);
		for (let scanCode = ScanCode.None; scanCode < ScanCode.MAX_VALUE; scanCode++) {
			consoleObservableLogger.debug('>>> Entering dumpDebugInfo()');
			if (IMMUTABLE_CODE_TO_KEY_CODE[scanCode] !== KeyCode.DependsOnKbLayout) {
				if (immutableSamples.indexOf(scanCode) === -1) {
					continue;
				}
			}

			if (cnt % 6 === 0) {
				result.push(`|       HW Code combination      |  Key  |    KeyCode combination    |          UI label         |        User settings       | WYSIWYG |`);
				result.push(`-----------------------------------------------------------------------------------------------------------------------------------------`);
			}
			cnt++;

			const mapping = this._codeInfo[scanCode];
			const strCode = ScanCodeUtils.toString(scanCode);
			consoleObservableLogger.debug(`dumpDebugInfo(): strCode → ${strCode}`);

			const mods = [0b000, 0b010, 0b101, 0b111];
			for (const mod of mods) {
				const ctrlKey = (mod & 0b001) ? true : false;
				consoleObservableLogger.debug(`dumpDebugInfo(): ctrlKey → ${ctrlKey}`);
				const shiftKey = (mod & 0b010) ? true : false;
				consoleObservableLogger.debug(`dumpDebugInfo(): shiftKey → ${shiftKey}`);
				const altKey = (mod & 0b100) ? true : false;
				consoleObservableLogger.debug(`dumpDebugInfo(): altKey → ${altKey}`);
				const scanCodeChord = new ScanCodeChord(ctrlKey, shiftKey, altKey, false, scanCode);
				consoleObservableLogger.debug(`dumpDebugInfo(): scanCodeChord → ${scanCodeChord}`);
				const keyCodeChord = this._resolveChord(scanCodeChord);
				consoleObservableLogger.debug(`dumpDebugInfo(): keyCodeChord → ${keyCodeChord}`);
				const strKeyCode = (keyCodeChord ? KeyCodeUtils.toString(keyCodeChord.keyCode) : null);
				consoleObservableLogger.debug(`dumpDebugInfo(): strKeyCode → ${strKeyCode}`);
				const resolvedKb = (keyCodeChord ? new WindowsNativeResolvedKeybinding(this, [keyCodeChord]) : null);
				consoleObservableLogger.debug(`dumpDebugInfo(): resolvedKb → ${resolvedKb}`);

				const outScanCode = `${ctrlKey ? 'Ctrl+' : ''}${shiftKey ? 'Shift+' : ''}${altKey ? 'Alt+' : ''}${strCode}`;
				consoleObservableLogger.debug(`dumpDebugInfo(): outScanCode → ${outScanCode}`);
				const ariaLabel = (resolvedKb ? resolvedKb.getAriaLabel() : null);
				consoleObservableLogger.debug(`dumpDebugInfo(): ariaLabel → ${ariaLabel}`);
				const outUILabel = (ariaLabel ? ariaLabel.replace(/Control\+/, 'Ctrl+') : null);
				consoleObservableLogger.debug(`dumpDebugInfo(): outUILabel → ${outUILabel}`);
				const outUserSettings = (resolvedKb ? resolvedKb.getUserSettingsLabel() : null);
				consoleObservableLogger.debug(`dumpDebugInfo(): outUserSettings → ${outUserSettings}`);
				const outKey = WindowsNativeResolvedKeybinding.getProducedChar(scanCodeChord, mapping);
				consoleObservableLogger.debug(`dumpDebugInfo(): outKey → ${outKey}`);
				const outKb = (strKeyCode ? `${ctrlKey ? 'Ctrl+' : ''}${shiftKey ? 'Shift+' : ''}${altKey ? 'Alt+' : ''}${strKeyCode}` : null);
				consoleObservableLogger.debug(`dumpDebugInfo(): outKb → ${outKb}`);
				const isWYSIWYG = (resolvedKb ? resolvedKb.isWYSIWYG() : false);
				consoleObservableLogger.debug(`dumpDebugInfo(): isWYSIWYG → ${isWYSIWYG}`);
				const outWYSIWYG = (isWYSIWYG ? '       ' : '   NO  ');
				consoleObservableLogger.debug(`dumpDebugInfo(): outWYSIWYG → ${outWYSIWYG}`);
				result.push(`| ${this._leftPad(outScanCode, 30)} | ${outKey} | ${this._leftPad(outKb, 25)} | ${this._leftPad(outUILabel, 25)} |  ${this._leftPad(outUserSettings, 25)} | ${outWYSIWYG} |`);
			}
			consoleObservableLogger.debug('<<< Exiting dumpDebugInfo()');
			result.push(`-----------------------------------------------------------------------------------------------------------------------------------------`);
		}


		return result.join('\n');
	}

	private _leftPad(str: string | null, cnt: number): string {
		if (str === null) {
			consoleObservableLogger.debug(`>>> Entering _leftPad(str=${str},cnt=${cnt})`);
			consoleObservableLogger.debug(`<<< Exiting _leftPad(str=${str},cnt=${cnt})`);
			str = 'null';
		}
		while (str.length < cnt) {
			str = ' ' + str;
		}
		consoleObservableLogger.debug(`_leftPad(str=${str},cnt=${cnt}): str → ${str}`);
		return str;
	}

	public getUILabelForKeyCode(keyCode: KeyCode): string {
		consoleObservableLogger.debug(`>>> Entering getUILabelForKeyCode(keyCode=${keyCode})`);
		consoleObservableLogger.debug(`<<< Exiting getUILabelForKeyCode(keyCode=${keyCode})`);
		return this._getLabelForKeyCode(keyCode);
	}

	public getAriaLabelForKeyCode(keyCode: KeyCode): string {
		consoleObservableLogger.debug(`>>> Entering getAriaLabelForKeyCode(keyCode=${keyCode})`);
		consoleObservableLogger.debug(`<<< Exiting getAriaLabelForKeyCode(keyCode=${keyCode})`);
		return this._getLabelForKeyCode(keyCode);
	}

	public getUserSettingsLabelForKeyCode(keyCode: KeyCode): string {
		if (this._isUSStandard) {
			consoleObservableLogger.debug(`>>> Entering getUserSettingsLabelForKeyCode(keyCode=${keyCode})`);
		consoleObservableLogger.debug(`<<< Exiting getUserSettingsLabelForKeyCode(keyCode=${keyCode})`);
			return KeyCodeUtils.toUserSettingsUS(keyCode);
		}
		return KeyCodeUtils.toUserSettingsGeneral(keyCode);
	}

	public getElectronAcceleratorForKeyBinding(chord: KeyCodeChord): string | null {
		consoleObservableLogger.debug(`>>> Entering getElectronAcceleratorForKeyBinding(chord=${chord})`);
		consoleObservableLogger.debug(`<<< Exiting getElectronAcceleratorForKeyBinding(chord=${chord})`);
		return KeyCodeUtils.toElectronAccelerator(chord.keyCode);
	}

	private _getLabelForKeyCode(keyCode: KeyCode): string {
		consoleObservableLogger.debug(`>>> Entering _getLabelForKeyCode(keyCode=${keyCode})`);
		consoleObservableLogger.debug(`<<< Exiting _getLabelForKeyCode(keyCode=${keyCode})`);
		return this._keyCodeToLabel[keyCode] || KeyCodeUtils.toString(KeyCode.Unknown);
	}

	public resolveKeyboardEvent(keyboardEvent: IKeyboardEvent): WindowsNativeResolvedKeybinding {
		consoleObservableLogger.debug(`>>> Entering resolveKeyboardEvent(keyboardEvent=${keyboardEvent})`);
		const ctrlKey = keyboardEvent.ctrlKey || (this._mapAltGrToCtrlAlt && keyboardEvent.altGraphKey);
		consoleObservableLogger.debug(`resolveKeyboardEvent(keyboardEvent=${keyboardEvent}): ctrlKey → ${ctrlKey}`);
		const altKey = keyboardEvent.altKey || (this._mapAltGrToCtrlAlt && keyboardEvent.altGraphKey);
		consoleObservableLogger.debug(`resolveKeyboardEvent(keyboardEvent=${keyboardEvent}): altKey → ${altKey}`);
		const chord = new KeyCodeChord(ctrlKey, keyboardEvent.shiftKey, altKey, keyboardEvent.metaKey, keyboardEvent.keyCode);
		consoleObservableLogger.debug(`resolveKeyboardEvent(keyboardEvent=${keyboardEvent}): chord → ${chord}`);
		consoleObservableLogger.debug(`<<< Exiting resolveKeyboardEvent(keyboardEvent=${keyboardEvent})`);
		return new WindowsNativeResolvedKeybinding(this, [chord]);
	}

	private _resolveChord(chord: Chord | null): KeyCodeChord | null {
		if (!chord) {
			consoleObservableLogger.debug(`>>> Entering _resolveChord(chord=${chord})`);
			consoleObservableLogger.debug(`<<< Exiting _resolveChord(chord=${chord})`);
			return null;
		}
		if (chord instanceof KeyCodeChord) {
			if (!this._keyCodeExists[chord.keyCode]) {
				return null;
			}
			return chord;
		}
		const keyCode = this._scanCodeToKeyCode[chord.scanCode] || KeyCode.Unknown;
		if (keyCode === KeyCode.Unknown || !this._keyCodeExists[keyCode]) {
			return null;
		}
		return new KeyCodeChord(chord.ctrlKey, chord.shiftKey, chord.altKey, chord.metaKey, keyCode);
	}

	public resolveKeybinding(keybinding: Keybinding): ResolvedKeybinding[] {
		const chords: KeyCodeChord[] = toEmptyArrayIfContainsNull(keybinding.chords.map(chord => this._resolveChord(chord)));
		if (chords.length > 0) {
			consoleObservableLogger.debug(`>>> Entering resolveKeybinding(keybinding=${keybinding})`);
		consoleObservableLogger.debug(`<<< Exiting resolveKeybinding(keybinding=${keybinding})`);
			return [new WindowsNativeResolvedKeybinding(this, chords)];
		}
		return [];
	}
}
