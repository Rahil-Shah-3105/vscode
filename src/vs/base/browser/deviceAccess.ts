consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// https://wicg.github.io/webusb/

interface UsbDevice {
	readonly deviceClass: number;
	readonly deviceProtocol: number;
	readonly deviceSubclass: number;
	readonly deviceVersionMajor: number;
	readonly deviceVersionMinor: number;
	readonly deviceVersionSubminor: number;
	readonly manufacturerName?: string;
	readonly productId: number;
	readonly productName?: string;
	readonly serialNumber?: string;
	readonly usbVersionMajor: number;
	readonly usbVersionMinor: number;
	readonly usbVersionSubminor: number;
	readonly vendorId: number;
}

interface USB {
	requestDevice(options: { filters: unknown[] }): Promise<UsbDevice>;
}

export interface UsbDeviceData {
	readonly deviceClass: number;
	readonly deviceProtocol: number;
	readonly deviceSubclass: number;
	readonly deviceVersionMajor: number;
	readonly deviceVersionMinor: number;
	readonly deviceVersionSubminor: number;
	readonly manufacturerName?: string;
	readonly productId: number;
	readonly productName?: string;
	readonly serialNumber?: string;
	readonly usbVersionMajor: number;
	readonly usbVersionMinor: number;
	readonly usbVersionSubminor: number;
	readonly vendorId: number;
}

export async function requestUsbDevice(options?: { filters?: unknown[] }): Promise<UsbDeviceData | undefined> {
	const usb = (navigator as Navigator & { usb?: USB }).usb;
	consoleObservableLogger.debug(`requestUsbDevice(options=${options}): usb → ${usb}`);
	if (!usb) {
		consoleObservableLogger.debug(`>>> Entering requestUsbDevice(options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting requestUsbDevice(options=${options})`);
		return undefined;
	}

	const device = await usb.requestDevice({ filters: options?.filters ?? [] });
	consoleObservableLogger.debug(`requestUsbDevice(options=${options}): device → ${device}`);
	if (!device) {
		return undefined;
	}

	return {
		deviceClass: device.deviceClass,
		deviceProtocol: device.deviceProtocol,
		deviceSubclass: device.deviceSubclass,
		deviceVersionMajor: device.deviceVersionMajor,
		deviceVersionMinor: device.deviceVersionMinor,
		deviceVersionSubminor: device.deviceVersionSubminor,
		manufacturerName: device.manufacturerName,
		productId: device.productId,
		productName: device.productName,
		serialNumber: device.serialNumber,
		usbVersionMajor: device.usbVersionMajor,
		usbVersionMinor: device.usbVersionMinor,
		usbVersionSubminor: device.usbVersionSubminor,
		vendorId: device.vendorId,
	};
}

// https://wicg.github.io/serial/

interface SerialPortInfo {
	readonly usbVendorId?: number | undefined;
	readonly usbProductId?: number | undefined;
}

interface SerialPort {
	getInfo(): SerialPortInfo;
}

interface Serial {
	requestPort(options: { filters: unknown[] }): Promise<SerialPort>;
}

export interface SerialPortData {
	readonly usbVendorId?: number | undefined;
	readonly usbProductId?: number | undefined;
}

export async function requestSerialPort(options?: { filters?: unknown[] }): Promise<SerialPortData | undefined> {
	const serial = (navigator as Navigator & { serial?: Serial }).serial;
	consoleObservableLogger.debug(`requestSerialPort(options=${options}): serial → ${serial}`);
	if (!serial) {
		consoleObservableLogger.debug(`>>> Entering requestSerialPort(options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting requestSerialPort(options=${options})`);
		return undefined;
	}

	const port = await serial.requestPort({ filters: options?.filters ?? [] });
	consoleObservableLogger.debug(`requestSerialPort(options=${options}): port → ${port}`);
	if (!port) {
		return undefined;
	}

	const info = port.getInfo();
	return {
		usbVendorId: info.usbVendorId,
		usbProductId: info.usbProductId
	};
}

// https://wicg.github.io/webhid/

interface HidDevice {
	readonly opened: boolean;
	readonly vendorId: number;
	readonly productId: number;
	readonly productName: string;
	readonly collections: [];
}

interface HID {
	requestDevice(options: { filters: unknown[] }): Promise<HidDevice[]>;
}

export interface HidDeviceData {
	readonly opened: boolean;
	readonly vendorId: number;
	readonly productId: number;
	readonly productName: string;
	readonly collections: [];
}

export async function requestHidDevice(options?: { filters?: unknown[] }): Promise<HidDeviceData | undefined> {
	const hid = (navigator as Navigator & { hid?: HID }).hid;
	consoleObservableLogger.debug(`requestHidDevice(options=${options}): hid → ${hid}`);
	if (!hid) {
		consoleObservableLogger.debug(`>>> Entering requestHidDevice(options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting requestHidDevice(options=${options})`);
		return undefined;
	}

	const devices = await hid.requestDevice({ filters: options?.filters ?? [] });
	consoleObservableLogger.debug(`requestHidDevice(options=${options}): devices → ${devices}`);
	if (!devices.length) {
		return undefined;
	}

	const device = devices[0];
	return {
		opened: device.opened,
		vendorId: device.vendorId,
		productId: device.productId,
		productName: device.productName,
		collections: device.collections
	};
}
