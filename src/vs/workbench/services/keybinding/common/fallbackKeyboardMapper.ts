consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ResolvedKeybinding, KeyCodeChord, Keybinding } from '../../../../base/common/keybindings.js';
import { OperatingSystem } from '../../../../base/common/platform.js';
import { IKeyboardEvent } from '../../../../platform/keybinding/common/keybinding.js';
import { USLayoutResolvedKeybinding } from '../../../../platform/keybinding/common/usLayoutResolvedKeybinding.js';
import { IKeyboardMapper } from '../../../../platform/keyboardLayout/common/keyboardMapper.js';

/**
 * A keyboard mapper to be used when reading the keymap from the OS fails.
 */
export class FallbackKeyboardMapper implements IKeyboardMapper {

	constructor(
		private readonly _mapAltGrToCtrlAlt: boolean,
		private readonly _OS: OperatingSystem,
	) { }

	public dumpDebugInfo(): string {
		consoleObservableLogger.debug('>>> Entering dumpDebugInfo()');
		consoleObservableLogger.debug('<<< Exiting dumpDebugInfo()');
		return 'FallbackKeyboardMapper dispatching on keyCode';
	}

	public resolveKeyboardEvent(keyboardEvent: IKeyboardEvent): ResolvedKeybinding {
		consoleObservableLogger.debug(`>>> Entering resolveKeyboardEvent(keyboardEvent=${keyboardEvent})`);
		const ctrlKey = keyboardEvent.ctrlKey || (this._mapAltGrToCtrlAlt && keyboardEvent.altGraphKey);
		consoleObservableLogger.debug(`resolveKeyboardEvent(keyboardEvent=${keyboardEvent}): ctrlKey → ${ctrlKey}`);
		const altKey = keyboardEvent.altKey || (this._mapAltGrToCtrlAlt && keyboardEvent.altGraphKey);
		const chord = new KeyCodeChord(
			ctrlKey,
			keyboardEvent.shiftKey,
			altKey,
			keyboardEvent.metaKey,
			keyboardEvent.keyCode
		);
		const result = this.resolveKeybinding(new Keybinding([chord]));
		consoleObservableLogger.debug(`resolveKeyboardEvent(keyboardEvent=${keyboardEvent}): altKey → ${altKey}`);
		consoleObservableLogger.debug(`resolveKeyboardEvent(keyboardEvent=${keyboardEvent}): chord → ${chord}`);
		return result[0];
	}

	public resolveKeybinding(keybinding: Keybinding): ResolvedKeybinding[] {
		consoleObservableLogger.debug(`>>> Entering resolveKeybinding(keybinding=${keybinding})`);
		consoleObservableLogger.debug(`<<< Exiting resolveKeybinding(keybinding=${keybinding})`);
		return USLayoutResolvedKeybinding.resolveKeybinding(keybinding, this._OS);
	}
}
