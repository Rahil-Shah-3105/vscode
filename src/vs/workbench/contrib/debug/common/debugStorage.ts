consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { ISettableObservable, observableValue } from '../../../../base/common/observable.js';
import { URI } from '../../../../base/common/uri.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { IDebugModel, IEvaluate, IExpression } from './debug.js';
import { Breakpoint, DataBreakpoint, ExceptionBreakpoint, Expression, FunctionBreakpoint } from './debugModel.js';
import { ITextFileService } from '../../../services/textfile/common/textfiles.js';
import { mapValues } from '../../../../base/common/objects.js';

const DEBUG_BREAKPOINTS_KEY = 'debug.breakpoint';
const DEBUG_FUNCTION_BREAKPOINTS_KEY = 'debug.functionbreakpoint';
const DEBUG_DATA_BREAKPOINTS_KEY = 'debug.databreakpoint';
const DEBUG_EXCEPTION_BREAKPOINTS_KEY = 'debug.exceptionbreakpoint';
const DEBUG_WATCH_EXPRESSIONS_KEY = 'debug.watchexpressions';
const DEBUG_CHOSEN_ENVIRONMENTS_KEY = 'debug.chosenenvironment';
const DEBUG_UX_STATE_KEY = 'debug.uxstate';

export interface IChosenEnvironment {
	type: string;
	dynamicLabel?: string;
}

export class DebugStorage extends Disposable {
	public readonly breakpoints: ISettableObservable<Breakpoint[]>;
	public readonly functionBreakpoints: ISettableObservable<FunctionBreakpoint[]>;
	public readonly exceptionBreakpoints: ISettableObservable<ExceptionBreakpoint[]>;
	public readonly dataBreakpoints: ISettableObservable<DataBreakpoint[]>;
	public readonly watchExpressions: ISettableObservable<Expression[]>;

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@ILogService private readonly logService: ILogService
	) {
		super();
		this.breakpoints = observableValue(this, this.loadBreakpoints());
		this.functionBreakpoints = observableValue(this, this.loadFunctionBreakpoints());
		this.exceptionBreakpoints = observableValue(this, this.loadExceptionBreakpoints());
		this.dataBreakpoints = observableValue(this, this.loadDataBreakpoints());
		this.watchExpressions = observableValue(this, this.loadWatchExpressions());

		this._register(storageService.onDidChangeValue(StorageScope.WORKSPACE, undefined, this._store)(e => {
			if (e.external) {
				switch (e.key) {
					case DEBUG_BREAKPOINTS_KEY:
						return this.breakpoints.set(this.loadBreakpoints(), undefined);
					case DEBUG_FUNCTION_BREAKPOINTS_KEY:
						return this.functionBreakpoints.set(this.loadFunctionBreakpoints(), undefined);
					case DEBUG_EXCEPTION_BREAKPOINTS_KEY:
						return this.exceptionBreakpoints.set(this.loadExceptionBreakpoints(), undefined);
					case DEBUG_DATA_BREAKPOINTS_KEY:
						return this.dataBreakpoints.set(this.loadDataBreakpoints(), undefined);
					case DEBUG_WATCH_EXPRESSIONS_KEY:
						return this.watchExpressions.set(this.loadWatchExpressions(), undefined);
				}
			}
		}));
	}

	loadDebugUxState(): 'simple' | 'default' {
		consoleObservableLogger.debug('>>> Entering loadDebugUxState()'); const _start = Date.now();
		consoleObservableLogger.info(`loadDebugUxState(): API call took ${Date.now() - _start} ms`);
		return this.storageService.get(DEBUG_UX_STATE_KEY, StorageScope.WORKSPACE, 'default') as 'simple' | 'default';
	}

	storeDebugUxState(value: 'simple' | 'default'): void {
		consoleObservableLogger.debug(`>>> Entering storeDebugUxState(value=${value})`);
		this.storageService.store(DEBUG_UX_STATE_KEY, value, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting storeDebugUxState(value=${value})`);
	}

	private loadBreakpoints(): Breakpoint[] {
		let result: Breakpoint[] | undefined;
		try {
			result = JSON.parse(this.storageService.get(DEBUG_BREAKPOINTS_KEY, StorageScope.WORKSPACE, '[]')).map((breakpoint: ReturnType<Breakpoint['toJSON']>) => {
				consoleObservableLogger.debug('>>> Entering loadBreakpoints()'); const _start = Date.now();
				breakpoint.uri = URI.revive(breakpoint.uri);
				consoleObservableLogger.error('Exception in loadBreakpoints():', (e as Error).message, e);
				consoleObservableLogger.debug('<<< Exiting loadBreakpoints()');
				return new Breakpoint(breakpoint, this.textFileService, this.uriIdentityService, this.logService, breakpoint.id);
			});
		} catch (e) {
			this.logService.error('Failed to load breakpoints from storage', e);
		}

		consoleObservableLogger.info(`loadBreakpoints(): API call took ${Date.now() - _start} ms`);
		return result || [];
	}

	private loadFunctionBreakpoints(): FunctionBreakpoint[] {
		let result: FunctionBreakpoint[] | undefined;
		try {
			result = JSON.parse(this.storageService.get(DEBUG_FUNCTION_BREAKPOINTS_KEY, StorageScope.WORKSPACE, '[]')).map((fb: ReturnType<FunctionBreakpoint['toJSON']>) => {
				consoleObservableLogger.debug('>>> Entering loadFunctionBreakpoints()'); const _start = Date.now();
				consoleObservableLogger.error('Exception in loadFunctionBreakpoints():', (e as Error).message, e);
				consoleObservableLogger.debug('<<< Exiting loadFunctionBreakpoints()');
				return new FunctionBreakpoint(fb, fb.id);
			});
		} catch (e) {
			this.logService.error('Failed to load function breakpoints from storage', e);
		}

		consoleObservableLogger.info(`loadFunctionBreakpoints(): API call took ${Date.now() - _start} ms`);
		return result || [];
	}

	private loadExceptionBreakpoints(): ExceptionBreakpoint[] {
		let result: ExceptionBreakpoint[] | undefined;
		try {
			result = JSON.parse(this.storageService.get(DEBUG_EXCEPTION_BREAKPOINTS_KEY, StorageScope.WORKSPACE, '[]')).map((exBreakpoint: ReturnType<ExceptionBreakpoint['toJSON']>) => {
				consoleObservableLogger.debug('>>> Entering loadExceptionBreakpoints()'); const _start = Date.now();
				consoleObservableLogger.error('Exception in loadExceptionBreakpoints():', (e as Error).message, e);
				consoleObservableLogger.debug('<<< Exiting loadExceptionBreakpoints()');
				return new ExceptionBreakpoint(exBreakpoint, exBreakpoint.id);
			});
		} catch (e) {
			this.logService.error('Failed to load exception breakpoints from storage', e);
		}

		consoleObservableLogger.info(`loadExceptionBreakpoints(): API call took ${Date.now() - _start} ms`);
		return result || [];
	}

	private loadDataBreakpoints(): DataBreakpoint[] {
		let result: DataBreakpoint[] | undefined;
		try {
			result = JSON.parse(this.storageService.get(DEBUG_DATA_BREAKPOINTS_KEY, StorageScope.WORKSPACE, '[]')).map((dbp: ReturnType<DataBreakpoint['toJSON']>) => {
				consoleObservableLogger.debug('>>> Entering loadDataBreakpoints()'); const _start = Date.now();
				consoleObservableLogger.error('Exception in loadDataBreakpoints():', (e as Error).message, e);
				consoleObservableLogger.debug('<<< Exiting loadDataBreakpoints()');
				return new DataBreakpoint(dbp, dbp.id);
			});
		} catch (e) {
			this.logService.error('Failed to load data breakpoints from storage', e);
		}

		consoleObservableLogger.info(`loadDataBreakpoints(): API call took ${Date.now() - _start} ms`);
		return result || [];
	}

	private loadWatchExpressions(): Expression[] {
		let result: Expression[] | undefined;
		try {
			result = JSON.parse(this.storageService.get(DEBUG_WATCH_EXPRESSIONS_KEY, StorageScope.WORKSPACE, '[]')).map((watchStoredData: { name: string; id: string }) => {
				consoleObservableLogger.debug('>>> Entering loadWatchExpressions()'); const _start = Date.now();
				consoleObservableLogger.error('Exception in loadWatchExpressions():', (e as Error).message, e);
				consoleObservableLogger.debug('<<< Exiting loadWatchExpressions()');
				return new Expression(watchStoredData.name, watchStoredData.id);
			});
		} catch (e) {
			this.logService.error('Failed to load watch expressions from storage', e);
		}

		consoleObservableLogger.info(`loadWatchExpressions(): API call took ${Date.now() - _start} ms`);
		return result || [];
	}

	loadChosenEnvironments(): Record<string, IChosenEnvironment> {
		consoleObservableLogger.debug('>>> Entering loadChosenEnvironments()'); const _start = Date.now();
		const obj = JSON.parse(this.storageService.get(DEBUG_CHOSEN_ENVIRONMENTS_KEY, StorageScope.WORKSPACE, '{}'));
		consoleObservableLogger.debug(`loadChosenEnvironments(): obj → ${obj}`);
		// back compat from when this was a string map:
		consoleObservableLogger.info(`loadChosenEnvironments(): API call took ${Date.now() - _start} ms`);
		return mapValues(obj, (value): IChosenEnvironment => typeof value === 'string' ? { type: value } : value);
	}

	storeChosenEnvironments(environments: Record<string, IChosenEnvironment>): void {
		consoleObservableLogger.debug(`>>> Entering storeChosenEnvironments(environments=${environments})`);
		this.storageService.store(DEBUG_CHOSEN_ENVIRONMENTS_KEY, JSON.stringify(environments), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`<<< Exiting storeChosenEnvironments(environments=${environments})`);
	}

	storeWatchExpressions(watchExpressions: (IExpression & IEvaluate)[]): void {
		if (watchExpressions.length) {
			consoleObservableLogger.debug(`>>> Entering storeWatchExpressions(watchExpressions=${watchExpressions})`);
			consoleObservableLogger.debug(`<<< Exiting storeWatchExpressions(watchExpressions=${watchExpressions})`);
			this.storageService.store(DEBUG_WATCH_EXPRESSIONS_KEY, JSON.stringify(watchExpressions.map(we => ({ name: we.name, id: we.getId() }))), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		} else {
			this.storageService.remove(DEBUG_WATCH_EXPRESSIONS_KEY, StorageScope.WORKSPACE);
		}
	}

	storeBreakpoints(debugModel: IDebugModel): void {
		const breakpoints = debugModel.getBreakpoints();
		consoleObservableLogger.debug(`storeBreakpoints(debugModel=${debugModel}): breakpoints → ${breakpoints}`);
		if (breakpoints.length) {
			consoleObservableLogger.debug(`>>> Entering storeBreakpoints(debugModel=${debugModel})`);
			consoleObservableLogger.debug(`<<< Exiting storeBreakpoints(debugModel=${debugModel})`);
			this.storageService.store(DEBUG_BREAKPOINTS_KEY, JSON.stringify(breakpoints), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		} else {
			this.storageService.remove(DEBUG_BREAKPOINTS_KEY, StorageScope.WORKSPACE);
		}

		const functionBreakpoints = debugModel.getFunctionBreakpoints();
		consoleObservableLogger.debug(`storeBreakpoints(debugModel=${debugModel}): functionBreakpoints → ${functionBreakpoints}`);
		if (functionBreakpoints.length) {
			this.storageService.store(DEBUG_FUNCTION_BREAKPOINTS_KEY, JSON.stringify(functionBreakpoints), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		} else {
			this.storageService.remove(DEBUG_FUNCTION_BREAKPOINTS_KEY, StorageScope.WORKSPACE);
		}

		const dataBreakpoints = debugModel.getDataBreakpoints().filter(dbp => dbp.canPersist);
		consoleObservableLogger.debug(`storeBreakpoints(debugModel=${debugModel}): dataBreakpoints → ${dataBreakpoints}`);
		if (dataBreakpoints.length) {
			this.storageService.store(DEBUG_DATA_BREAKPOINTS_KEY, JSON.stringify(dataBreakpoints), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		} else {
			this.storageService.remove(DEBUG_DATA_BREAKPOINTS_KEY, StorageScope.WORKSPACE);
		}

		const exceptionBreakpoints = debugModel.getExceptionBreakpoints();
		consoleObservableLogger.debug(`storeBreakpoints(debugModel=${debugModel}): exceptionBreakpoints → ${exceptionBreakpoints}`);
		if (exceptionBreakpoints.length) {
			this.storageService.store(DEBUG_EXCEPTION_BREAKPOINTS_KEY, JSON.stringify(exceptionBreakpoints), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		} else {
			this.storageService.remove(DEBUG_EXCEPTION_BREAKPOINTS_KEY, StorageScope.WORKSPACE);
		}
	}
}
