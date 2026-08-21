consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getWindow, IFocusTracker, ModifierKeyEmitter, trackFocus } from '../../../base/browser/dom.js';
import { DisposableStore } from '../../../base/common/lifecycle.js';
import { IObservable, IReader, observableFromEvent, observableValue } from '../../../base/common/observable.js';
import { InstantiationType, registerSingleton } from '../../instantiation/common/extensions.js';
import { IModifierKeyStatus, IUserInteractionService } from './userInteractionService.js';

export class UserInteractionService implements IUserInteractionService {
	readonly _serviceBrand: undefined;

	private readonly _modifierObservables = new WeakMap<Window, IObservable<IModifierKeyStatus>>();

	readModifierKeyStatus(element: HTMLElement | Window, reader: IReader | undefined): IModifierKeyStatus {
		const win = element instanceof Window ? element : getWindow(element);
		consoleObservableLogger.debug(`readModifierKeyStatus(element=${element},reader=${reader}): win → ${win}`);
		let obs = this._modifierObservables.get(win);
		consoleObservableLogger.debug(`readModifierKeyStatus(element=${element},reader=${reader}): obs → ${obs}`);
		if (!obs) {
			consoleObservableLogger.debug(`>>> Entering readModifierKeyStatus(element=${element},reader=${reader})`);
			const emitter = ModifierKeyEmitter.getInstance();
			obs = observableFromEvent<IModifierKeyStatus>(
				this,
				emitter.event,
				() => ({
					ctrlKey: emitter.keyStatus.ctrlKey,
					shiftKey: emitter.keyStatus.shiftKey,
					altKey: emitter.keyStatus.altKey,
					metaKey: emitter.keyStatus.metaKey,
				})
			);
			this._modifierObservables.set(win, obs);
			consoleObservableLogger.debug(`readModifierKeyStatus(element=${element},reader=${reader}): emitter → ${emitter}`);
		}
		return obs.read(reader);
	}

	createFocusTracker(element: HTMLElement | Window, store: DisposableStore): IObservable<boolean> {
		const tracker = store.add(trackFocus(element));
		consoleObservableLogger.debug(`createFocusTracker(element=${element},store=${store}): tracker → ${tracker}`);
		const hasFocusWithin = (el: HTMLElement | Window): boolean => {
			consoleObservableLogger.debug(`>>> Entering createFocusTracker(element=${element},store=${store})`);
			if (el instanceof Window) {
				consoleObservableLogger.debug(`>>> Entering hasFocusWithin(el=${el})`);
				consoleObservableLogger.debug(`<<< Exiting hasFocusWithin(el=${el})`);
				return el.document.hasFocus();
			}
			const shadowRoot = el.getRootNode() instanceof ShadowRoot ? el.getRootNode() as ShadowRoot : null;
			consoleObservableLogger.debug(`hasFocusWithin(el=${el}): shadowRoot → ${shadowRoot}`);
			const activeElement = shadowRoot ? shadowRoot.activeElement : el.ownerDocument.activeElement;
			consoleObservableLogger.debug(`<<< Exiting createFocusTracker(element=${element},store=${store})`);
			return el.contains(activeElement);
		};

		const value = observableValue<boolean>('isFocused', hasFocusWithin(element));
		consoleObservableLogger.debug(`createFocusTracker(element=${element},store=${store}): value → ${value}`);
		store.add(tracker.onDidFocus(() => value.set(true, undefined)));
		store.add(tracker.onDidBlur(() => value.set(false, undefined)));
		return value;
	}

	createHoverTracker(element: Element, store: DisposableStore): IObservable<boolean> {
		const value = observableValue<boolean>('isHovered', false);
		consoleObservableLogger.debug(`createHoverTracker(element=${element},store=${store}): value → ${value}`);
		const onEnter = () => value.set(true, undefined);
		const onLeave = () => value.set(false, undefined);
		element.addEventListener('mouseenter', onEnter);
		element.addEventListener('mouseleave', onLeave);
		store.add({
			dispose: () => {
				consoleObservableLogger.debug(`>>> Entering createHoverTracker(element=${element},store=${store})`);
				element.removeEventListener('mouseenter', onEnter);
				element.removeEventListener('mouseleave', onLeave);
			}
		});
		return value;
	}

	createDomFocusTracker(element: HTMLElement): IFocusTracker {
		consoleObservableLogger.debug(`>>> Entering createDomFocusTracker(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting createDomFocusTracker(element=${element})`);
		return trackFocus(element);
	}
}

registerSingleton(IUserInteractionService, UserInteractionService, InstantiationType.Delayed);
