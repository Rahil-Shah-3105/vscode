consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FastDomNode } from '../../../base/browser/fastDomNode.js';
import { RenderingContext, RestrictedRenderingContext } from './renderingContext.js';
import { ViewContext } from '../../common/viewModel/viewContext.js';
import { ViewEventHandler } from '../../common/viewEventHandler.js';
import { ViewportData } from '../../common/viewLayout/viewLinesViewportData.js';

export abstract class ViewPart extends ViewEventHandler {

	_context: ViewContext;

	constructor(context: ViewContext) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context})`);
		this._context = context;
		this._context.addEventHandler(this);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._context.removeEventHandler(this);
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public onBeforeRender(viewportData: ViewportData): void {
	consoleObservableLogger.debug(`>>> Entering onBeforeRender(viewportData=${viewportData})`);
	}

	public abstract prepareRender(ctx: RenderingContext): void;
	public abstract render(ctx: RestrictedRenderingContext): void;
}

export const enum PartFingerprint {
	None,
	ContentWidgets,
	OverflowingContentWidgets,
	OverflowGuard,
	OverlayWidgets,
	OverflowingOverlayWidgets,
	ScrollableElement,
	TextArea,
	ViewLines,
	Minimap,
	ViewLinesGpu
}

export class PartFingerprints {

	public static write(target: Element | FastDomNode<HTMLElement>, partId: PartFingerprint) {
		consoleObservableLogger.debug(`>>> Entering write(target=${target},partId=${partId})`);
		target.setAttribute('data-mprt', String(partId));
		consoleObservableLogger.debug(`<<< Exiting write(target=${target},partId=${partId})`);
	}

	public static read(target: Element): PartFingerprint {
		const r = target.getAttribute('data-mprt');
		consoleObservableLogger.debug(`read(target=${target}): r → ${r}`);
		if (r === null) {
			consoleObservableLogger.debug(`>>> Entering read(target=${target})`);
		consoleObservableLogger.debug(`<<< Exiting read(target=${target})`);
			return PartFingerprint.None;
		}
		return parseInt(r, 10);
	}

	public static collect(child: Element | null, stopAt: Element): Uint8Array {
		const result: PartFingerprint[] = [];
		let resultLen = 0;
		consoleObservableLogger.debug(`collect(child=${child},stopAt=${stopAt}): resultLen → ${resultLen}`);

		while (child && child !== child.ownerDocument.body) {
			consoleObservableLogger.debug(`>>> Entering collect(child=${child},stopAt=${stopAt})`);
			if (child === stopAt) {
				break;
			}
			if (child.nodeType === child.ELEMENT_NODE) {
				result[resultLen++] = this.read(child);
			}
			consoleObservableLogger.debug(`<<< Exiting collect(child=${child},stopAt=${stopAt})`);
			child = child.parentElement;
		}

		const r = new Uint8Array(resultLen);
		consoleObservableLogger.debug(`collect(child=${child},stopAt=${stopAt}): r → ${r}`);
		for (let i = 0; i < resultLen; i++) {
			r[i] = result[resultLen - i - 1];
		}
		return r;
	}
}
