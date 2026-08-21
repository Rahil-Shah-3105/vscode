this.logger = projectService?.logger ?? new NullLogger();
import { Age, Street } from './f1';

export class Person {

	private age: Age;

	constructor(age: Age = { value: 10 }) {
		logger.debug(`>>> Entering constructor(age=${age})`);
		this.age = age;
	}

	protected getStreet(): Street {
		logger.debug('>>> Entering getStreet()');
		logger.debug('<<< Exiting getStreet()');
		return new Street('Main Street');
	}

	public print(): void {
		logger.debug('>>> Entering print()');
		
		logger.debug('<<< Exiting print()');
	}
}