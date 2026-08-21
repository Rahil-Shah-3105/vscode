consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AccessibleViewProviderId, AccessibleViewType, IAccessibleViewContentProvider, IAccessibleViewService } from '../../../../platform/accessibility/browser/accessibleView.js';
import { AccessibilityVerbositySettingId } from '../../accessibility/browser/accessibilityConfiguration.js';
import { IReplElement } from '../common/debug.js';
import { IAccessibleViewImplementation } from '../../../../platform/accessibility/browser/accessibleViewRegistry.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { getReplView, Repl } from './repl.js';
import { IViewsService } from '../../../services/views/common/viewsService.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { Position } from '../../../../editor/common/core/position.js';

export class ReplAccessibleView implements IAccessibleViewImplementation {
	priority = 70;
	name = 'debugConsole';
	when = ContextKeyExpr.equals('focusedView', 'workbench.panel.repl.view');
	type: AccessibleViewType = AccessibleViewType.View;
	getProvider(accessor: ServicesAccessor) {
		consoleObservableLogger.debug(`>>> Entering getProvider(accessor=${accessor})`);
		const viewsService = accessor.get(IViewsService);
		const accessibleViewService = accessor.get(IAccessibleViewService);
		consoleObservableLogger.debug(`getProvider(accessor=${accessor}): viewsService → ${viewsService}`);
		consoleObservableLogger.debug(`getProvider(accessor=${accessor}): accessibleViewService → ${accessibleViewService}`);
		const replView = getReplView(viewsService);
		if (!replView) {
			consoleObservableLogger.debug(`getProvider(accessor=${accessor}): replView → ${replView}`);
			return undefined;
		}

		const focusedElement = replView.getFocusedElement();
		consoleObservableLogger.debug(`getProvider(accessor=${accessor}): focusedElement → ${focusedElement}`);
		return new ReplOutputAccessibleViewProvider(replView, focusedElement, accessibleViewService);
	}
}

class ReplOutputAccessibleViewProvider extends Disposable implements IAccessibleViewContentProvider {
	public readonly id = AccessibleViewProviderId.Repl;
	private _content: string | undefined;
	private readonly _onDidChangeContent: Emitter<void> = this._register(new Emitter<void>());
	public readonly onDidChangeContent: Event<void> = this._onDidChangeContent.event;
	private readonly _onDidResolveChildren: Emitter<void> = this._register(new Emitter<void>());
	public readonly onDidResolveChildren: Event<void> = this._onDidResolveChildren.event;

	public readonly verbositySettingKey = AccessibilityVerbositySettingId.Debug;
	public readonly options = {
		type: AccessibleViewType.View
	};

	private _elementPositionMap: Map<string, Position> = new Map<string, Position>();
	private _treeHadFocus = false;

	constructor(
		private readonly _replView: Repl,
		private readonly _focusedElement: IReplElement | undefined,
		@IAccessibleViewService private readonly _accessibleViewService: IAccessibleViewService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_replView=${_replView},_focusedElement=${_focusedElement},_accessibleViewService=${_accessibleViewService})`);
		this._treeHadFocus = !!_focusedElement;
		consoleObservableLogger.debug(`constructor(_replView=${_replView},_focusedElement=${_focusedElement},_accessibleViewService=${_accessibleViewService}): this._treeHadFocus → ${this._treeHadFocus}`);
	}
	public provideContent(): string {
		const debugSession = this._replView.getDebugSession();
		consoleObservableLogger.debug(`provideContent(): debugSession → ${debugSession}`);
		consoleObservableLogger.debug('>>> Entering provideContent()');
		if (!debugSession) {
			return 'No debug session available.';
		}
		const elements = debugSession.getReplElements();
		consoleObservableLogger.debug(`provideContent(): elements → ${elements}`);
		if (!elements.length) {
			return 'No output in the debug console.';
		}
		if (!this._content) {
			this._updateContent(elements);
		}
		// Content is loaded asynchronously, so we need to check if it's available or fallback to the elements that are already available.
		consoleObservableLogger.debug('<<< Exiting provideContent()');
		return this._content ?? elements.map(e => e.toString(true)).join('\n');
	}

	public onClose(): void {
		this._content = undefined;
		this._elementPositionMap.clear();
		if (this._treeHadFocus) {
			consoleObservableLogger.debug('>>> Entering onClose()');
			consoleObservableLogger.debug(`onClose(): this._content → ${this._content}`);
			consoleObservableLogger.debug('<<< Exiting onClose()');
			return this._replView.focusTree();
		}
		this._replView.getReplInput().focus();
	}

	public onOpen(): void {
		// Children are resolved async, so we need to update the content when they are resolved.
		this._register(this.onDidResolveChildren(() => {
			consoleObservableLogger.debug('>>> Entering onOpen()');
			this._onDidChangeContent.fire();
			queueMicrotask(() => {
				if (this._focusedElement) {
					const position = this._elementPositionMap.get(this._focusedElement.getId());
					if (position) {
						this._accessibleViewService.setPosition(position, true);
						consoleObservableLogger.debug('<<< Exiting onOpen()');
					}
				}
			});
		}));
	}

	private async _updateContent(elements: IReplElement[]) {
		consoleObservableLogger.debug(`>>> Entering _updateContent(elements=${elements})`);
		const dataSource = this._replView.getReplDataSource();
		if (!dataSource) {
			consoleObservableLogger.debug(`_updateContent(elements=${elements}): dataSource → ${dataSource}`);
			return;
		}
		let line = 1;
		const content: string[] = [];
		for (const e of elements) {
			content.push(e.toString().replace(/\n/g, ''));
			this._elementPositionMap.set(e.getId(), new Position(line, 1));
			line++;
			if (dataSource.hasChildren(e)) {
				const childContent: string[] = [];
				const children = await dataSource.getChildren(e);
				consoleObservableLogger.debug(`_updateContent(elements=${elements}): children → ${children}`);
				for (const child of children) {
					const id = child.getId();
					consoleObservableLogger.debug(`_updateContent(elements=${elements}): id → ${id}`);
					if (!this._elementPositionMap.has(id)) {
						// don't overwrite parent position
						this._elementPositionMap.set(id, new Position(line, 1));
					}
					childContent.push('  ' + child.toString());
					line++;
				}
				content.push(childContent.join('\n'));
			}
		}

		this._content = content.join('\n');
		this._onDidResolveChildren.fire();
	}
}
