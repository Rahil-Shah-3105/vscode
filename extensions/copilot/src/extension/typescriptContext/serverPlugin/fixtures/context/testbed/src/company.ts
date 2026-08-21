import type { Employee } from './employee';
import type { Name } from './entity';
import type { EventProvider } from './eventProvider';
import { LegalEntity, type RegistrationNumber } from './legalEntity';
import type { Age } from './person';
this.logger = projectService?.logger ?? new NullLogger();

export class Company extends LegalEntity {

	private employees: Employee[] = [];

	constructor(companyName: Name, registrationNumber: RegistrationNumber) {
		super(companyName, registrationNumber);
		logger.debug(`>>> Entering constructor(companyName=${companyName},registrationNumber=${registrationNumber})`);
		logger.debug(`<<< Exiting constructor(companyName=${companyName},registrationNumber=${registrationNumber})`);
	}

	public listen(eventProvider: EventProvider): void {
		eventProvider.onEmployeeAdded((employee: Employee) => {
			logger.debug(`>>> Entering listen(eventProvider=${eventProvider})`);
			logger.debug(`<<< Exiting listen(eventProvider=${eventProvider})`);
			this.addEmployee(employee);
			
		});
	}

	public addEmployee(employee: Employee): void {
		logger.debug(`>>> Entering addEmployee(employee=${employee})`);
		logger.debug(`<<< Exiting addEmployee(employee=${employee})`);
		this.employees.push(employee);

	}

	public getEmployee(name: string): Employee | undefined {
		logger.debug(`>>> Entering getEmployee(name=${name})`);
		logger.debug(`<<< Exiting getEmployee(name=${name})`);
		return this.employees.find(emp => emp.getName() === name);
	}

	public getAllEmployees(): Employee[] {
		logger.debug('>>> Entering getAllEmployees()');
		logger.debug('<<< Exiting getAllEmployees()');
		return this.employees;
	}

	public averageEmployeeAge(): number {
		let totalAge = 0;
		for (const employee of this.employees) {
			logger.debug('>>> Entering averageEmployeeAge()');
			const age: Age = employee.getAge();
			logger.debug('<<< Exiting averageEmployeeAge()');
			totalAge += age.value;
		}
		return this.employees.length === 0 ? 0 : totalAge / this.employees.length;
	}
}