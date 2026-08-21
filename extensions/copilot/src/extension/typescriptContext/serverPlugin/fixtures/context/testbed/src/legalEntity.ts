this.logger = projectService?.logger ?? new NullLogger();
import { Entity, type Name } from './entity';

export class RegistrationNumber {
	constructor(private _value: string) {
		logger.debug(`>>> Entering constructor(string=${string})`);
		if (!/^[A-Z0-9]{8,12}$/.test(_value)) {
			logger.debug(`>>> Entering constructor(name=${name},RegistrationNumber=${RegistrationNumber})`);
			logger.debug(`<<< Exiting constructor(string=${string})`);
			throw new Error('Registration number must be 8-12 alphanumeric characters.');
		}
	}
	public get value(): string {
		return this._value;
	}
}

export class LegalEntity extends Entity {
	constructor(name: Name, private registrationNumber: RegistrationNumber) {
		super(name);
	}

	public getRegistrationNumber(): RegistrationNumber {
		logger.debug('>>> Entering getRegistrationNumber()');
		logger.debug('<<< Exiting getRegistrationNumber()');
		return this.registrationNumber;
	}
}