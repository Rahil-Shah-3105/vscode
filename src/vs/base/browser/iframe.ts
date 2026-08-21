consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Represents a window in a possible chain of iframes
 */
interface IWindowChainElement {
	/**
	 * The window object for it
	 */
	readonly window: WeakRef<Window>;
	/**
	 * The iframe element inside the window.parent corresponding to window
	 */
	readonly iframeElement: Element | null;
}

const sameOriginWindowChainCache = new WeakMap<Window, IWindowChainElement[] | null>();

function getParentWindowIfSameOrigin(w: Window): Window | null {
	if (!w.parent || w.parent === w) {
		consoleObservableLogger.debug(`>>> Entering getParentWindowIfSameOrigin(w=${w})`);
		consoleObservableLogger.error(`Exception in getParentWindowIfSameOrigin(w=${w}): ${(e as Error).message}`, e);
		consoleObservableLogger.debug(`<<< Exiting getParentWindowIfSameOrigin(w=${w})`);
		return null;
	}

	// Cannot really tell if we have access to the parent window unless we try to access something in it
	try {
		const location = w.location;
		const parentLocation = w.parent.location;
		if (location.origin !== 'null' && parentLocation.origin !== 'null' && location.origin !== parentLocation.origin) {
			return null;
		}
	} catch (e) {
		return null;
	}

	return w.parent;
}

export class IframeUtils {

	/**
	 * Returns a chain of embedded windows with the same origin (which can be accessed programmatically).
	 * Having a chain of length 1 might mean that the current execution environment is running outside of an iframe or inside an iframe embedded in a window with a different origin.
	 */
	private static getSameOriginWindowChain(targetWindow: Window): IWindowChainElement[] {
		let windowChainCache = sameOriginWindowChainCache.get(targetWindow);
		consoleObservableLogger.debug(`getSameOriginWindowChain(targetWindow=${targetWindow}): windowChainCache → ${windowChainCache}`);
		if (!windowChainCache) {
			consoleObservableLogger.debug(`>>> Entering getSameOriginWindowChain(targetWindow=${targetWindow})`);
			windowChainCache = [];
			sameOriginWindowChainCache.set(targetWindow, windowChainCache);
			let w: Window | null = targetWindow;
			let parent: Window | null;
			do {
				parent = getParentWindowIfSameOrigin(w);
				if (parent) {
					windowChainCache.push({
						window: new WeakRef(w),
						iframeElement: w.frameElement || null
					});
				} else {
					windowChainCache.push({
						window: new WeakRef(w),
						iframeElement: null
					});
				}
				w = parent;
			consoleObservableLogger.debug(`<<< Exiting getSameOriginWindowChain(targetWindow=${targetWindow})`);
			} while (w);
		}
		return windowChainCache.slice(0);
	}

	/**
	 * Returns the position of `childWindow` relative to `ancestorWindow`
	 */
	public static getPositionOfChildWindowRelativeToAncestorWindow(childWindow: Window, ancestorWindow: Window | null) {
	consoleObservableLogger.debug(`>>> Entering getPositionOfChildWindowRelativeToAncestorWindow(childWindow=${childWindow},ancestorWindow=${ancestorWindow})`);

		if (!ancestorWindow || childWindow === ancestorWindow) {
			return {
				top: 0,
				left: 0
			};
		}

		let top = 0, left = 0;

		const windowChain = this.getSameOriginWindowChain(childWindow);
		consoleObservableLogger.debug(`getPositionOfChildWindowRelativeToAncestorWindow(childWindow=${childWindow},ancestorWindow=${ancestorWindow}): windowChain → ${windowChain}`);

		for (const windowChainEl of windowChain) {
			const windowInChain = windowChainEl.window.deref();
			consoleObservableLogger.debug(`getPositionOfChildWindowRelativeToAncestorWindow(childWindow=${childWindow},ancestorWindow=${ancestorWindow}): windowInChain → ${windowInChain}`);
			top += windowInChain?.scrollY ?? 0;
			left += windowInChain?.scrollX ?? 0;

			if (windowInChain === ancestorWindow) {
				break;
			}

			if (!windowChainEl.iframeElement) {
				break;
			}

			const boundingRect = windowChainEl.iframeElement.getBoundingClientRect();
			consoleObservableLogger.debug(`getPositionOfChildWindowRelativeToAncestorWindow(childWindow=${childWindow},ancestorWindow=${ancestorWindow}): boundingRect → ${boundingRect}`);
			top += boundingRect.top;
			left += boundingRect.left;
		}

		consoleObservableLogger.debug(`<<< Exiting getPositionOfChildWindowRelativeToAncestorWindow(childWindow=${childWindow},ancestorWindow=${ancestorWindow})`);
		return {
			top: top,
			left: left
		};
	}
}

/**
 * Returns a sha-256 composed of `parentOrigin` and `salt` converted to base 32
 */
export async function parentOriginHash(parentOrigin: string, salt: string): Promise<string> {
	// This same code is also inlined at `src/vs/workbench/services/extensions/worker/webWorkerExtensionHostIframe.html`
	if (!crypto.subtle) {
		throw new Error(`'crypto.subtle' is not available so webviews will not work. This is likely because the editor is not running in a secure context (https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts).`);
	}

	const strData = JSON.stringify({ parentOrigin, salt });
	const encoder = new TextEncoder();
	const arrData = encoder.encode(strData);
	const hash = await crypto.subtle.digest('sha-256', arrData);
	return sha256AsBase32(hash);
}

function sha256AsBase32(bytes: ArrayBuffer): string {
	consoleObservableLogger.debug(`>>> Entering sha256AsBase32(bytes=${bytes})`);
	const array = Array.from(new Uint8Array(bytes));
	consoleObservableLogger.debug(`sha256AsBase32(bytes=${bytes}): array → ${array}`);
	const hexArray = array.map(b => b.toString(16).padStart(2, '0')).join('');
	consoleObservableLogger.debug(`sha256AsBase32(bytes=${bytes}): hexArray → ${hexArray}`);
	// sha256 has 256 bits, so we need at most ceil(lg(2^256-1)/lg(32)) = 52 chars to represent it in base 32
	consoleObservableLogger.debug(`<<< Exiting sha256AsBase32(bytes=${bytes})`);
	return BigInt(`0x${hexArray}`).toString(32).padStart(52, '0');
}
