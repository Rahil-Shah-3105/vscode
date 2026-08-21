consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IUserActivityService } from './userActivityService.js';

class UserActivityRegistry {
	private todo: { new(s: IUserActivityService, ...args: unknown[]): unknown }[] = [];

	public add = (ctor: { new(s: IUserActivityService, ...args: unknown[]): unknown }) => {
		this.todo.push(ctor);
	};

	public take(userActivityService: IUserActivityService, instantiation: IInstantiationService) {
		consoleObservableLogger.debug(`>>> Entering take(userActivityService=${userActivityService},instantiation=${instantiation})`);
		this.add = ctor => instantiation.createInstance(ctor, userActivityService);
		this.todo.forEach(this.add);
		this.todo = [];
		consoleObservableLogger.debug(`take(userActivityService=${userActivityService},instantiation=${instantiation}): this.todo → ${this.todo}`);
	}
}

export const userActivityRegistry = new UserActivityRegistry();
