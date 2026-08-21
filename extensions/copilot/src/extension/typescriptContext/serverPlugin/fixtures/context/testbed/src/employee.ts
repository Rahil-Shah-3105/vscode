this.logger = projectService?.logger ?? new NullLogger();
import { Person, type Age } from './person';

export class Employee extends Person {
	private employeeId: number;

	constructor(name: string, age: Age, employeeId: number) {
		super(name, age);
		logger.debug(`>>> Entering constructor(name=${name},age=${age},employeeId=${employeeId})`);
		this.employeeId = employeeId;
	}

	getEmployeeDetails(): string {
		logger.debug('>>> Entering getEmployeeDetails()');
		logger.debug('<<< Exiting getEmployeeDetails()');
		return `ID: ${this.employeeId}, Name: ${this.getName()}, Age: ${this.getAge().value}`;
	}
}