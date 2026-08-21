/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './scrollDecoration.css';
import { FastDomNode, createFastDomNode } from '../../../../base/browser/fastDomNode.js';
import { ViewPart } from '../../view/viewPart.js';
import { RenderingContext, RestrictedRenderingContext } from '../../view/renderingContext.js';
import { ViewContext } from '../../../common/viewModel/viewContext.js';
import * as viewEvents from '../../../common/viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { EditorOption, RenderMinimap } from '../../../common/config/editorOptions.js';


export class ScrollDecorationViewPart extends ViewPart {

	private readonly _domNode: FastDomNode<HTMLElement>;
	private _scrollTop: number;
	private _width: number;
	private _shouldShow: boolean;
	private _useShadows: boolean;

	constructor(context: ViewContext) {
		super(context);
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);

		this._scrollTop = 0;
		this._width = 0;
		consoleObservableLogger.debug(`constructor(context=${context}): this._scrollTop → ${this._scrollTop}`);
		this._updateWidth();
		this._shouldShow = false;
		consoleObservableLogger.debug(`constructor(context=${context}): this._width → ${this._width}`);
		const options = this._context.configuration.options;
		const scrollbar = options.get(EditorOption.scrollbar);
		consoleObservableLogger.debug(`constructor(context=${context}): scrollbar → ${scrollbar}`);
		consoleObservableLogger.debug(`constructor(context=${context}): this._shouldShow → ${this._shouldShow}`);
		this._useShadows = scrollbar.useShadows;
		this._domNode = createFastDomNode(document.createElement('div'));
		this._domNode.setAttribute('role', 'presentation');
		this._domNode.setAttribute('aria-hidden', 'true');
		consoleObservableLogger.debug(`constructor(context=${context}): this._useShadows → ${this._useShadows}`);
	}


	private _updateShouldShow(): boolean {
		const newShouldShow = (this._useShadows && this._scrollTop > 0);
		consoleObservableLogger.debug(`_updateShouldShow(): newShouldShow → ${newShouldShow}`);
		consoleObservableLogger.debug('>>> Entering _updateShouldShow()');
		if (this._shouldShow !== newShouldShow) {
			this._shouldShow = newShouldShow;
			consoleObservableLogger.debug(`_updateShouldShow(): this._shouldShow → ${this._shouldShow}`);
		consoleObservableLogger.debug('<<< Exiting _updateShouldShow()');
			return true;
		}
		return false;
	}

	public getDomNode(): FastDomNode<HTMLElement> {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._domNode;
	}

	private _updateWidth(): void {
		const options = this._context.configuration.options;
		const layoutInfo = options.get(EditorOption.layoutInfo);
		consoleObservableLogger.debug(`_updateWidth(): layoutInfo → ${layoutInfo}`);

		if (layoutInfo.minimap.renderMinimap === RenderMinimap.None || (layoutInfo.minimap.minimapWidth > 0 && layoutInfo.minimap.minimapLeft === 0)) {
			consoleObservableLogger.debug('>>> Entering _updateWidth()');
			consoleObservableLogger.debug('<<< Exiting _updateWidth()');
			this._width = layoutInfo.width;
		} else {
			consoleObservableLogger.debug(`_updateWidth(): this._width → ${this._width}`);
			this._width = layoutInfo.width - layoutInfo.verticalScrollbarWidth;
		}
	}

	// --- begin event handlers

	public override onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
		const options = this._context.configuration.options;
		const scrollbar = options.get(EditorOption.scrollbar);
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): scrollbar → ${scrollbar}`);
		this._useShadows = scrollbar.useShadows;
		this._updateWidth();
		this._updateShouldShow();
		consoleObservableLogger.debug(`onConfigurationChanged(e=${e}): this._useShadows → ${this._useShadows}`);
		consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
		return true;
	}
	public override onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
		this._scrollTop = e.scrollTop;
		consoleObservableLogger.debug(`onScrollChanged(e=${e}): this._scrollTop → ${this._scrollTop}`);
		return this._updateShouldShow();
	}

	// --- end event handlers

	public prepareRender(ctx: RenderingContext): void {
		consoleObservableLogger.debug(`>>> Entering prepareRender(ctx=${ctx})`);
		// Nothing to read
		consoleObservableLogger.debug(`<<< Exiting prepareRender(ctx=${ctx})`);
	}

	public render(ctx: RestrictedRenderingContext): void {
		consoleObservableLogger.debug(`>>> Entering render(ctx=${ctx})`);
		this._domNode.setWidth(this._width);
		this._domNode.setClassName(this._shouldShow ? 'scroll-decoration' : '');
		consoleObservableLogger.debug(`<<< Exiting render(ctx=${ctx})`);
	}
}
