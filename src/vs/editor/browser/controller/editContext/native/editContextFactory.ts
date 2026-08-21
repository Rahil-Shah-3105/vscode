consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/


export namespace EditContext {

	/**
	 * Create an edit context.
	 */
	export function create(window: Window, options?: EditContextInit): EditContext {
		consoleObservableLogger.debug(`>>> Entering create(window=${window},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting create(window=${window},options=${options})`);
		return new (window as unknown as { EditContext: new (options?: EditContextInit) => EditContext }).EditContext(options);
	}
}
