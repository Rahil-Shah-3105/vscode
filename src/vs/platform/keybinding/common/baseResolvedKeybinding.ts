consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { illegalArgument } from '../../../base/common/errors.js';
import { AriaLabelProvider, ElectronAcceleratorLabelProvider, UILabelProvider, UserSettingsLabelProvider } from '../../../base/common/keybindingLabels.js';
import { Chord, SingleModifierChord, ResolvedKeybinding, ResolvedChord } from '../../../base/common/keybindings.js';
import { OperatingSystem } from '../../../base/common/platform.js';

export abstract class BaseResolvedKeybinding<T extends Chord> extends ResolvedKeybinding {

	protected readonly _os: OperatingSystem;
	protected readonly _chords: readonly T[];

	constructor(os: OperatingSystem, chords: readonly T[]) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(os=${os},chords=${chords})`);
		if (chords.length === 0) {
			throw illegalArgument(`chords`);
		}
		this._os = os;
		this._chords = chords;
		consoleObservableLogger.debug(`constructor(os=${os},chords=${chords}): this._os → ${this._os}`);
	}

	public getLabel(): string | null {
		consoleObservableLogger.debug('>>> Entering getLabel()');
		consoleObservableLogger.debug('<<< Exiting getLabel()');
		return UILabelProvider.toLabel(this._os, this._chords, (keybinding) => this._getLabel(keybinding));
	}

	public getAriaLabel(): string | null {
		consoleObservableLogger.debug('>>> Entering getAriaLabel()');
		consoleObservableLogger.debug('<<< Exiting getAriaLabel()');
		return AriaLabelProvider.toLabel(this._os, this._chords, (keybinding) => this._getAriaLabel(keybinding));
	}

	public getElectronAccelerator(): string | null {
		if (this._chords.length > 1) {
			consoleObservableLogger.debug('>>> Entering getElectronAccelerator()');
			// [Electron Accelerators] Electron cannot handle chords
			consoleObservableLogger.debug('<<< Exiting getElectronAccelerator()');
			return null;
		}
		if (this._chords[0].isDuplicateModifierCase()) {
			// [Electron Accelerators] Electron cannot handle modifier only keybindings
			// e.g. "shift shift"
			return null;
		}
		return ElectronAcceleratorLabelProvider.toLabel(this._os, this._chords, (keybinding) => this._getElectronAccelerator(keybinding));
	}

	public getUserSettingsLabel(): string | null {
		consoleObservableLogger.debug('>>> Entering getUserSettingsLabel()');
		consoleObservableLogger.debug('<<< Exiting getUserSettingsLabel()');
		return UserSettingsLabelProvider.toLabel(this._os, this._chords, (keybinding) => this._getUserSettingsLabel(keybinding));
	}

	public isWYSIWYG(): boolean {
		consoleObservableLogger.debug('>>> Entering isWYSIWYG()');
		consoleObservableLogger.debug('<<< Exiting isWYSIWYG()');
		return this._chords.every((keybinding) => this._isWYSIWYG(keybinding));
	}

	public hasMultipleChords(): boolean {
		consoleObservableLogger.debug('>>> Entering hasMultipleChords()');
		consoleObservableLogger.debug('<<< Exiting hasMultipleChords()');
		return (this._chords.length > 1);
	}

	public getChords(): ResolvedChord[] {
		consoleObservableLogger.debug('>>> Entering getChords()');
		consoleObservableLogger.debug('<<< Exiting getChords()');
		return this._chords.map((keybinding) => this._getChord(keybinding));
	}

	private _getChord(keybinding: T): ResolvedChord {
		consoleObservableLogger.debug(`>>> Entering _getChord(keybinding=${keybinding})`);
		consoleObservableLogger.debug(`<<< Exiting _getChord(keybinding=${keybinding})`);
		return new ResolvedChord(
			keybinding.ctrlKey,
			keybinding.shiftKey,
			keybinding.altKey,
			keybinding.metaKey,
			this._getLabel(keybinding),
			this._getAriaLabel(keybinding)
		);
	}

	public getDispatchChords(): (string | null)[] {
		consoleObservableLogger.debug('>>> Entering getDispatchChords()');
		consoleObservableLogger.debug('<<< Exiting getDispatchChords()');
		return this._chords.map((keybinding) => this._getChordDispatch(keybinding));
	}

	public getSingleModifierDispatchChords(): (SingleModifierChord | null)[] {
		consoleObservableLogger.debug('>>> Entering getSingleModifierDispatchChords()');
		consoleObservableLogger.debug('<<< Exiting getSingleModifierDispatchChords()');
		return this._chords.map((keybinding) => this._getSingleModifierChordDispatch(keybinding));
	}

	protected abstract _getLabel(keybinding: T): string | null;
	protected abstract _getAriaLabel(keybinding: T): string | null;
	protected abstract _getElectronAccelerator(keybinding: T): string | null;
	protected abstract _getUserSettingsLabel(keybinding: T): string | null;
	protected abstract _isWYSIWYG(keybinding: T): boolean;
	protected abstract _getChordDispatch(keybinding: T): string | null;
	protected abstract _getSingleModifierChordDispatch(keybinding: T): SingleModifierChord | null;
}
