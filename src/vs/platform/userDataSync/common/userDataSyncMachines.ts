consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { isAndroid, isChrome, isEdge, isFirefox, isSafari, isWeb, Platform, platform, PlatformToString } from '../../../base/common/platform.js';
import { escapeRegExpCharacters } from '../../../base/common/strings.js';
import { localize } from '../../../nls.js';
import { IEnvironmentService } from '../../environment/common/environment.js';
import { IFileService } from '../../files/common/files.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';
import { IProductService } from '../../product/common/productService.js';
import { getServiceMachineId } from '../../externalServices/common/serviceMachineId.js';
import { IStorageService, StorageScope, StorageTarget } from '../../storage/common/storage.js';
import { IUserData, IUserDataManifest, IUserDataSyncLogService, IUserDataSyncStoreService } from './userDataSync.js';

export interface IMachineData {
	id: string;
	name: string;
	disabled?: boolean;
	platform?: string;
}

export interface IMachinesData {
	version: number;
	machines: IMachineData[];
}

export type IUserDataSyncMachine = Readonly<IMachineData> & { readonly isCurrent: boolean };

export const IUserDataSyncMachinesService = createDecorator<IUserDataSyncMachinesService>('IUserDataSyncMachinesService');
export interface IUserDataSyncMachinesService {
	_serviceBrand: undefined;

	readonly onDidChange: Event<void>;

	getMachines(manifest?: IUserDataManifest): Promise<IUserDataSyncMachine[]>;

	addCurrentMachine(manifest?: IUserDataManifest): Promise<void>;
	removeCurrentMachine(manifest?: IUserDataManifest): Promise<void>;
	renameMachine(machineId: string, name: string): Promise<void>;
	setEnablements(enbalements: [string, boolean][]): Promise<void>;
}

const currentMachineNameKey = 'sync.currentMachineName';

const Safari = 'Safari';
const Chrome = 'Chrome';
const Edge = 'Edge';
const Firefox = 'Firefox';
const Android = 'Android';

export function isWebPlatform(platform: string) {
	consoleObservableLogger.debug(`>>> Entering isWebPlatform(platform=${platform})`);
	switch (platform) {
		case Safari:
		case Chrome:
		case Edge:
		case Firefox:
		case Android:
		case PlatformToString(Platform.Web):
	consoleObservableLogger.debug(`<<< Exiting isWebPlatform(platform=${platform})`);
			return true;
	}
	return false;
}

function getPlatformName(): string {
	consoleObservableLogger.debug('>>> Entering getPlatformName()');
	if (isSafari) { return Safari; }
	if (isChrome) { return Chrome; }
	if (isEdge) { return Edge; }
	if (isFirefox) { return Firefox; }
	if (isAndroid) { return Android; }
	consoleObservableLogger.debug('<<< Exiting getPlatformName()');
	return PlatformToString(isWeb ? Platform.Web : platform);
}

export class UserDataSyncMachinesService extends Disposable implements IUserDataSyncMachinesService {

	private static readonly VERSION = 1;
	private static readonly RESOURCE = 'machines';

	_serviceBrand: undefined;

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange = this._onDidChange.event;

	private readonly currentMachineIdPromise: Promise<string>;
	private userData: IUserData | null = null;

	constructor(
		@IEnvironmentService environmentService: IEnvironmentService,
		@IFileService fileService: IFileService,
		@IStorageService private readonly storageService: IStorageService,
		@IUserDataSyncStoreService private readonly userDataSyncStoreService: IUserDataSyncStoreService,
		@IUserDataSyncLogService private readonly logService: IUserDataSyncLogService,
		@IProductService private readonly productService: IProductService,
	) {
		super();
		this.currentMachineIdPromise = getServiceMachineId(environmentService, fileService, storageService);
	}

	async getMachines(manifest?: IUserDataManifest): Promise<IUserDataSyncMachine[]> {
		consoleObservableLogger.debug(`>>> Entering getMachines(manifest=${manifest})`);
		const currentMachineId = await this.currentMachineIdPromise;
		const machineData = await this.readMachinesData(manifest);
		consoleObservableLogger.debug(`getMachines(manifest=${manifest}): machineData → ${machineData}`);
		return machineData.machines.map<IUserDataSyncMachine>(machine => ({ ...machine, ...{ isCurrent: machine.id === currentMachineId } }));
	}

	async addCurrentMachine(manifest?: IUserDataManifest): Promise<void> {
		const currentMachineId = await this.currentMachineIdPromise;
		const machineData = await this.readMachinesData(manifest);
		consoleObservableLogger.debug(`addCurrentMachine(manifest=${manifest}): machineData → ${machineData}`);
		if (!machineData.machines.some(({ id }) => id === currentMachineId)) {
			consoleObservableLogger.debug(`>>> Entering addCurrentMachine(manifest=${manifest})`);
			machineData.machines.push({ id: currentMachineId, name: this.computeCurrentMachineName(machineData.machines), platform: getPlatformName() });
			await this.writeMachinesData(machineData);
			consoleObservableLogger.debug(`<<< Exiting addCurrentMachine(manifest=${manifest})`);
		}
	}

	async removeCurrentMachine(manifest?: IUserDataManifest): Promise<void> {
		const currentMachineId = await this.currentMachineIdPromise;
		const machineData = await this.readMachinesData(manifest);
		consoleObservableLogger.debug(`removeCurrentMachine(manifest=${manifest}): machineData → ${machineData}`);
		const updatedMachines = machineData.machines.filter(({ id }) => id !== currentMachineId);
		consoleObservableLogger.debug(`removeCurrentMachine(manifest=${manifest}): updatedMachines → ${updatedMachines}`);
		if (updatedMachines.length !== machineData.machines.length) {
			consoleObservableLogger.debug(`>>> Entering removeCurrentMachine(manifest=${manifest})`);
			machineData.machines = updatedMachines;
			await this.writeMachinesData(machineData);
			consoleObservableLogger.debug(`<<< Exiting removeCurrentMachine(manifest=${manifest})`);
		}
	}

	async renameMachine(machineId: string, name: string, manifest?: IUserDataManifest): Promise<void> {
		const machineData = await this.readMachinesData(manifest);
		consoleObservableLogger.debug(`renameMachine(machineId=${machineId},name=${name},manifest=${manifest}): machineData → ${machineData}`);
		const machine = machineData.machines.find(({ id }) => id === machineId);
		consoleObservableLogger.debug(`renameMachine(machineId=${machineId},name=${name},manifest=${manifest}): machine → ${machine}`);
		if (machine) {
			consoleObservableLogger.debug(`>>> Entering renameMachine(machineId=${machineId},name=${name},manifest=${manifest})`);
			machine.name = name;
			await this.writeMachinesData(machineData);
			const currentMachineId = await this.currentMachineIdPromise;
			if (machineId === currentMachineId) {
				this.storageService.store(currentMachineNameKey, name, StorageScope.APPLICATION, StorageTarget.MACHINE);
				consoleObservableLogger.debug(`<<< Exiting renameMachine(machineId=${machineId},name=${name},manifest=${manifest})`);
			}
		}
	}

	async setEnablements(enablements: [string, boolean][]): Promise<void> {
		const machineData = await this.readMachinesData();
		for (const [machineId, enabled] of enablements) {
			consoleObservableLogger.debug(`>>> Entering setEnablements(enablements=${enablements})`);
			const machine = machineData.machines.find(machine => machine.id === machineId);
			if (machine) {
				machine.disabled = enabled ? undefined : true;
				consoleObservableLogger.debug(`setEnablements(enablements=${enablements}): machine.disabled → ${machine.disabled}`);
			}
		}
		await this.writeMachinesData(machineData);
	}

	private computeCurrentMachineName(machines: IMachineData[]): string {
		const previousName = this.storageService.get(currentMachineNameKey, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`computeCurrentMachineName(machines=${machines}): previousName → ${previousName}`);
		if (previousName) {
			consoleObservableLogger.debug(`>>> Entering computeCurrentMachineName(machines=${machines})`); const _start = Date.now();
			if (!machines.some(machine => machine.name === previousName)) {
				return previousName;
			}
			consoleObservableLogger.debug(`<<< Exiting computeCurrentMachineName(machines=${machines})`);
			this.storageService.remove(currentMachineNameKey, StorageScope.APPLICATION);
		}

		const namePrefix = `${this.productService.embedderIdentifier ? `${this.productService.embedderIdentifier} - ` : ''}${getPlatformName()} (${this.productService.nameShort})`;
		consoleObservableLogger.debug(`computeCurrentMachineName(machines=${machines}): namePrefix → ${namePrefix}`);
		const nameRegEx = new RegExp(`${escapeRegExpCharacters(namePrefix)}\\s#(\\d+)`);
		consoleObservableLogger.debug(`computeCurrentMachineName(machines=${machines}): nameRegEx → ${nameRegEx}`);
		let nameIndex = 0;
		consoleObservableLogger.debug(`computeCurrentMachineName(machines=${machines}): nameIndex → ${nameIndex}`);
		for (const machine of machines) {
			const matches = nameRegEx.exec(machine.name);
			consoleObservableLogger.debug(`computeCurrentMachineName(machines=${machines}): matches → ${matches}`);
			const index = matches ? parseInt(matches[1]) : 0;
			nameIndex = index > nameIndex ? index : nameIndex;
		}
		consoleObservableLogger.info(`computeCurrentMachineName(machines=${machines}): API call took ${Date.now() - _start} ms`);
		return `${namePrefix} #${nameIndex + 1}`;
	}

	private async readMachinesData(manifest?: IUserDataManifest): Promise<IMachinesData> {
		this.userData = await this.readUserData(manifest);
		const machinesData = this.parse(this.userData);
		if (machinesData.version !== UserDataSyncMachinesService.VERSION) {
			consoleObservableLogger.debug(`>>> Entering readMachinesData(manifest=${manifest})`);
			throw new Error(localize('error incompatible', "Cannot read machines data as the current version is incompatible. Please update {0} and try again.", this.productService.nameLong));
		}
		return machinesData;
	}

	private async writeMachinesData(machinesData: IMachinesData): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering writeMachinesData(machinesData=${machinesData})`);
		const content = JSON.stringify(machinesData);
		consoleObservableLogger.debug(`writeMachinesData(machinesData=${machinesData}): content → ${content}`);
		const ref = await this.userDataSyncStoreService.writeResource(UserDataSyncMachinesService.RESOURCE, content, this.userData?.ref || null);
		this.userData = { ref, content };
		this._onDidChange.fire();
		consoleObservableLogger.debug(`writeMachinesData(machinesData=${machinesData}): this.userData → ${this.userData}`);
	}

	private async readUserData(manifest?: IUserDataManifest): Promise<IUserData> {
		if (this.userData) {
		consoleObservableLogger.debug(`>>> Entering readUserData(manifest=${manifest})`);

			const latestRef = manifest && manifest.latest ? manifest.latest[UserDataSyncMachinesService.RESOURCE] : undefined;
			consoleObservableLogger.debug(`readUserData(manifest=${manifest}): latestRef → ${latestRef}`);

			// Last time synced resource and latest resource on server are same
			if (this.userData.ref === latestRef) {
				return this.userData;
			}

			// There is no resource on server and last time it was synced with no resource
			if (latestRef === undefined && this.userData.content === null) {
				return this.userData;
			}
		}

		consoleObservableLogger.debug(`<<< Exiting readUserData(manifest=${manifest})`);
		return this.userDataSyncStoreService.readResource(UserDataSyncMachinesService.RESOURCE, this.userData);
	}

	private parse(userData: IUserData): IMachinesData {
		if (userData.content !== null) {
			consoleObservableLogger.debug(`>>> Entering parse(userData=${userData})`);
			try {
				return JSON.parse(userData.content);
			} catch (e) {
				consoleObservableLogger.error(`Exception in parse(userData=${userData}): ${(e as Error).message}`, e);
				this.logService.error(e);
			consoleObservableLogger.debug(`<<< Exiting parse(userData=${userData})`);
			}
		}
		return {
			version: UserDataSyncMachinesService.VERSION,
			machines: []
		};
	}
}
