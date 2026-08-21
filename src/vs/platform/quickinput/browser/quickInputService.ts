consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../base/common/cancellation.js';
import { Emitter } from '../../../base/common/event.js';
import { IContextKey, IContextKeyService, RawContextKey } from '../../contextkey/common/contextkey.js';
import { IInstantiationService } from '../../instantiation/common/instantiation.js';
import { ILayoutService } from '../../layout/browser/layoutService.js';
import { IOpenerService } from '../../opener/common/opener.js';
import { QuickAccessController } from './quickAccess.js';
import { IQuickAccessController } from '../common/quickAccess.js';
import { IInputBox, IInputOptions, IKeyMods, IPickOptions, IQuickInputButton, IQuickInputService, IQuickNavigateConfiguration, IQuickPick, IQuickPickItem, IQuickTree, IQuickTreeItem, IQuickWidget, QuickInputAlignment, QuickInputHideReason, QuickPickInput } from '../common/quickInput.js';
import { defaultButtonStyles, defaultCountBadgeStyles, defaultInputBoxStyles, defaultKeybindingLabelStyles, defaultProgressBarStyles, defaultToggleStyles, getListStyles } from '../../theme/browser/defaultStyles.js';
import { activeContrastBorder, asCssVariable, pickerGroupBorder, pickerGroupForeground, quickInputBackground, quickInputForeground, quickInputListFocusBackground, quickInputListFocusForeground, quickInputListFocusIconForeground, quickInputTitleBackground, widgetBorder, widgetShadow } from '../../theme/common/colorRegistry.js';
import { IThemeService, Themable } from '../../theme/common/themeService.js';
import { IQuickInputOptions, IQuickInputStyles, QuickInputHoverDelegate } from './quickInput.js';
import { QuickInputController, IQuickInputControllerHost } from './quickInputController.js';
import { IConfigurationService } from '../../configuration/common/configuration.js';
import { getWindow } from '../../../base/browser/dom.js';
import { IObservable, autorun, observableValue } from '../../../base/common/observable.js';

export class QuickInputService extends Themable implements IQuickInputService {

	declare readonly _serviceBrand: undefined;

	get backButton(): IQuickInputButton { return this.controller.backButton; }

	private readonly _alignment = observableValue<QuickInputAlignment>(this, 'top');
	readonly alignment: IObservable<QuickInputAlignment> = this._alignment;

	private readonly _onShow = this._register(new Emitter<void>());
	readonly onShow = this._onShow.event;

	private readonly _onHide = this._register(new Emitter<void>());
	readonly onHide = this._onHide.event;

	private _controller: QuickInputController | undefined;
	private get controller(): QuickInputController {
		if (!this._controller) {
			this._controller = this._register(this.createController());
		}

		return this._controller;
	}

	private get hasController() { return !!this._controller; }
	get currentQuickInput() { return this.controller.currentQuickInput; }

	private _quickAccess: IQuickAccessController | undefined;
	get quickAccess(): IQuickAccessController {
		if (!this._quickAccess) {
			this._quickAccess = this._register(this.instantiationService.createInstance(QuickAccessController));
		}

		return this._quickAccess;
	}

	private readonly contexts = new Map<string, IContextKey<boolean>>();

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IContextKeyService protected readonly contextKeyService: IContextKeyService,
		@IThemeService themeService: IThemeService,
		@ILayoutService protected readonly layoutService: ILayoutService,
		@IConfigurationService protected readonly configurationService: IConfigurationService,
	) {
		super(themeService);
	}

	protected createController(host: IQuickInputControllerHost = this.layoutService, options?: Partial<IQuickInputOptions>): QuickInputController {
		const defaultOptions: IQuickInputOptions = {
			idPrefix: 'quickInput_',
			container: host.activeContainer,
			ignoreFocusOut: () => false,
			backKeybindingLabel: () => undefined,
			setContextKey: (id?: string) => this.setContextKey(id),
			linkOpenerDelegate: (content) => {
				consoleObservableLogger.debug(`>>> Entering createController(host=${host},options=${options})`);
				// HACK: https://github.com/microsoft/vscode/issues/173691
				this.instantiationService.invokeFunction(accessor => {
					const openerService = accessor.get(IOpenerService);
					openerService.open(content, { allowCommands: true, fromUserGesture: true });
				});
				consoleObservableLogger.debug(`>>> Entering setContextKey(id=${id})`);
				consoleObservableLogger.debug(`<<< Exiting createController(host=${host},options=${options})`);
				consoleObservableLogger.debug(`<<< Exiting setContextKey(id=${id})`);
			},
			returnFocus: () => host.focus(),
			styles: this.computeStyles(),
			hoverDelegate: this._register(this.instantiationService.createInstance(QuickInputHoverDelegate))
		};

		const controller = this._register(this.instantiationService.createInstance(
			QuickInputController,
			{
				...defaultOptions,
				...options
			}
		));

		consoleObservableLogger.debug(`createController(host=${host},options=${options}): controller → ${controller}`);
		controller.layout(host.activeContainerDimension, host.activeContainerOffset.quickPickTop);

		// Layout changes
		this._register(host.onDidLayoutActiveContainer(dimension => {
			if (getWindow(host.activeContainer) === getWindow(controller.container)) {
				controller.layout(dimension, host.activeContainerOffset.quickPickTop);
			}
		}));
		this._register(host.onDidChangeActiveContainer(() => {
			if (controller.isVisible()) {
				return;
			}

			controller.layout(host.activeContainerDimension, host.activeContainerOffset.quickPickTop);
		}));

		// Context keys
		this._register(controller.onShow(() => {
			this.resetContextKeys();
			this._onShow.fire();
		}));
		this._register(controller.onHide(() => {
			this.resetContextKeys();
			this._onHide.fire();
		}));

		// Mirror alignment from controller
		this._register(autorun(reader => {
			this._alignment.set(controller.alignment.read(reader), undefined);
		}));

		return controller;
	}

	private setContextKey(id?: string) {
		consoleObservableLogger.debug(`>>> Entering setContextKey(id=${id})`);
		let key: IContextKey<boolean> | undefined;
		if (id) {
			key = this.contexts.get(id);
			if (!key) {
				key = new RawContextKey<boolean>(id, false)
					.bindTo(this.contextKeyService);
				this.contexts.set(id, key);
			}
		}

		if (key && key.get()) {
			return; // already active context
		}

		this.resetContextKeys();

		key?.set(true);
		consoleObservableLogger.debug(`<<< Exiting setContextKey(id=${id})`);
	}

	private resetContextKeys() {
		consoleObservableLogger.debug('>>> Entering resetContextKeys()');
		this.contexts.forEach(context => {
			if (context.get()) {
				context.reset();
				consoleObservableLogger.debug('<<< Exiting resetContextKeys()');
			}
		});
	}

	pick<T extends IQuickPickItem, O extends IPickOptions<T>>(picks: Promise<QuickPickInput<T>[]> | QuickPickInput<T>[], options?: O, token: CancellationToken = CancellationToken.None): Promise<(O extends { canPickMany: true } ? T[] : T) | undefined> {
		consoleObservableLogger.debug(`<<< Exiting pick(picks=${picks},options=${options},token=<redacted>)`);
		return this.controller.pick(picks, options, token);
	}

	input(options: IInputOptions = {}, token: CancellationToken = CancellationToken.None): Promise<string | undefined> {
		return this.controller.input(options, token);
	}

	createQuickPick<T extends IQuickPickItem>(options: { useSeparators: true }): IQuickPick<T, { useSeparators: true }>;
	createQuickPick<T extends IQuickPickItem>(options?: { useSeparators: boolean }): IQuickPick<T, { useSeparators: false }>;
	createQuickPick<T extends IQuickPickItem>(options: { useSeparators: boolean } = { useSeparators: false }): IQuickPick<T, { useSeparators: boolean }> {
		consoleObservableLogger.debug(`>>> Entering createQuickPick(options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting createQuickPick(options=${options})`);
		return this.controller.createQuickPick(options);
	}

	createInputBox(): IInputBox {
		consoleObservableLogger.debug('>>> Entering createInputBox()');
		consoleObservableLogger.debug('<<< Exiting createInputBox()');
		return this.controller.createInputBox();
	}

	createQuickWidget(): IQuickWidget {
		consoleObservableLogger.debug('>>> Entering createQuickWidget()');
		consoleObservableLogger.debug('<<< Exiting createQuickWidget()');
		return this.controller.createQuickWidget();
	}

	createQuickTree<T extends IQuickTreeItem>(): IQuickTree<T> {
		consoleObservableLogger.debug('>>> Entering createQuickTree()');
		consoleObservableLogger.debug('<<< Exiting createQuickTree()');
		return this.controller.createQuickTree();
	}

	focus() {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.controller.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	toggle() {
		consoleObservableLogger.debug('>>> Entering toggle()');
		this.controller.toggle();
		consoleObservableLogger.debug('<<< Exiting toggle()');
	}

	navigate(next: boolean, quickNavigate?: IQuickNavigateConfiguration) {
		consoleObservableLogger.debug(`>>> Entering navigate(next=${next},quickNavigate=${quickNavigate})`);
		this.controller.navigate(next, quickNavigate);
		consoleObservableLogger.debug(`<<< Exiting navigate(next=${next},quickNavigate=${quickNavigate})`);
	}

	accept(keyMods?: IKeyMods) {
		consoleObservableLogger.debug(`>>> Entering accept(keyMods=${keyMods})`);
		consoleObservableLogger.debug(`<<< Exiting accept(keyMods=${keyMods})`);
		return this.controller.accept(keyMods);
	}

	back() {
		consoleObservableLogger.debug('>>> Entering back()');
		consoleObservableLogger.debug('<<< Exiting back()');
		return this.controller.back();
	}

	cancel(reason?: QuickInputHideReason): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering cancel(reason=${reason})`);
		consoleObservableLogger.debug(`<<< Exiting cancel(reason=${reason})`);
		return this.controller.cancel(reason);
	}

	setAlignment(alignment: 'top' | 'center' | { top: number; left: number }): void {
		consoleObservableLogger.debug(`>>> Entering setAlignment(alignment=${alignment})`);
		this.controller.setAlignment(alignment);
		consoleObservableLogger.debug(`<<< Exiting setAlignment(alignment=${alignment})`);
	}

	toggleHover(): void {
		if (this.hasController) {
			consoleObservableLogger.debug('>>> Entering toggleHover()');
			this.controller.toggleHover();
			consoleObservableLogger.debug('<<< Exiting toggleHover()');
		}
	}

	override updateStyles() {
		consoleObservableLogger.debug('>>> Entering updateStyles()');
		if (this.hasController) {
			this.controller.applyStyles(this.computeStyles());
			consoleObservableLogger.debug('<<< Exiting updateStyles()');
		}
	}

	private computeStyles(): IQuickInputStyles {
		consoleObservableLogger.debug('>>> Entering computeStyles()');
		consoleObservableLogger.debug('<<< Exiting computeStyles()');
		return {
			widget: {
				quickInputBackground: asCssVariable(quickInputBackground),
				quickInputForeground: asCssVariable(quickInputForeground),
				quickInputTitleBackground: asCssVariable(quickInputTitleBackground),
				widgetBorder: asCssVariable(widgetBorder),
				widgetShadow: asCssVariable(widgetShadow),
			},
			inputBox: defaultInputBoxStyles,
			toggle: defaultToggleStyles,
			countBadge: defaultCountBadgeStyles,
			button: defaultButtonStyles,
			progressBar: defaultProgressBarStyles,
			keybindingLabel: defaultKeybindingLabelStyles,
			list: getListStyles({
				listBackground: quickInputBackground,
				listFocusBackground: quickInputListFocusBackground,
				listFocusForeground: quickInputListFocusForeground,
				// Look like focused when inactive.
				listInactiveFocusForeground: quickInputListFocusForeground,
				listInactiveSelectionIconForeground: quickInputListFocusIconForeground,
				listInactiveFocusBackground: quickInputListFocusBackground,
				listInactiveSelectionBackground: quickInputListFocusBackground,
				listInactiveSelectionForeground: quickInputListFocusForeground,
				listFocusOutline: activeContrastBorder,
				listInactiveFocusOutline: activeContrastBorder,
				treeStickyScrollBackground: quickInputBackground,
			}),
			pickerGroup: {
				pickerGroupBorder: asCssVariable(pickerGroupBorder),
				pickerGroupForeground: asCssVariable(pickerGroupForeground),
			}
		};
	}
}
