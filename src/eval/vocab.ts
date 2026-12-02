// Vocabulary for synthetic documents (principle 4). Names are common first names and
// surnames combined at random; companies, streets and neighbourhoods are invented.
export const ES_FIRST_F = ["María", "Guadalupe", "Mariana", "Fernanda", "Daniela", "Sofía", "Valeria", "Ximena", "Lucía", "Paola", "Verónica", "Alejandra", "Gabriela", "Rosa", "Patricia", "Andrea", "Itzel", "Montserrat", "Araceli", "Leticia", "Norma", "Brenda"] as const;
export const ES_FIRST_M = ["José", "Juan", "Luis", "Carlos", "Jorge", "Miguel", "Alejandro", "Rodrigo", "Ernesto", "Joaquín", "Ricardo", "Alberto", "Fernando", "Eduardo", "Javier", "Raúl", "Arturo", "Héctor", "Iván", "Emiliano", "Diego", "Mauricio"] as const;
export const ES_SURNAMES = ["Hernández", "García", "Martínez", "López", "González", "Pérez", "Rodríguez", "Sánchez", "Ramírez", "Cruz", "Flores", "Gómez", "Morales", "Vázquez", "Reyes", "Jiménez", "Torres", "Díaz", "Gutiérrez", "Ruiz", "Mendoza", "Aguilar", "Ortiz", "Moreno", "Castillo", "Romero", "Álvarez", "Méndez", "Chávez", "Rivera", "Juárez", "Ramos", "Domínguez", "Herrera", "Medina", "Castro", "Vargas", "Guzmán", "Velázquez", "Muñoz", "Rojas", "Contreras", "Salazar", "Luna", "Ortega", "Ibarra", "Esparza", "Villalobos", "Montiel", "Ochoa", "Zamora", "Calderón", "Peña", "Núñez"] as const;
export const EN_FIRST = ["James", "Mary", "Robert", "Patricia", "Michael", "Jennifer", "David", "Linda", "William", "Elizabeth", "Thomas", "Susan", "Daniel", "Jessica", "Matthew", "Sarah", "Andrew", "Karen", "Kevin", "Emily", "Brian", "Megan", "Samuel", "Priya", "Ethan", "Olivia"] as const;
export const EN_LAST = ["Smith", "Johnson", "Williams", "Brown", "Jones", "Miller", "Davis", "Wilson", "Anderson", "Taylor", "Thomas", "Moore", "Jackson", "Martin", "Thompson", "White", "Harris", "Clark", "Lewis", "Walker", "Hall", "Young", "Allen", "Wright", "Ellison", "Becker", "Okafor", "Nguyen"] as const;

export const ES_COMPANY_PATTERNS = [
  (w: string, s: string) => `Abarrotes ${w}`,
  (w: string, s: string) => `Despacho ${s} y Asociados`,
  (w: string, s: string) => `Grupo ${w} S.A. de C.V.`,
  (w: string, s: string) => `Constructora ${w}`,
  (w: string, s: string) => `Clínica ${w}`,
  (w: string, s: string) => `Ferretería ${w}`,
  (w: string, s: string) => `Distribuidora ${w} del Norte`,
  (w: string, s: string) => `Inmobiliaria ${w}`,
  (w: string, s: string) => `Notaría ${s} ${w}`,
] as const;
export const ES_COMPANY_WORDS = ["La Esperanza", "El Trigal", "Peñasco Azul", "Cielo Norte", "Los Pinos", "Santa Fe del Bajío", "Río Bravo", "La Palma", "Monte Alto", "Valle Verde", "Las Lomas", "San Isidro", "El Roble", "Puerta Real", "Tres Ríos"] as const;
export const EN_COMPANY_PATTERNS = [
  (w: string, s: string) => `${w} Logistics`,
  (w: string, s: string) => `${w} Analytics LLC`,
  (w: string, s: string) => `${s} & Partners`,
  (w: string, s: string) => `${w} Dental Group`,
  (w: string, s: string) => `${w} Supply Co.`,
  (w: string, s: string) => `${w} Realty`,
] as const;
export const EN_COMPANY_WORDS = ["Brightwater", "Halcyon", "Northfield", "Bluestone", "Silverline", "Redwood", "Harborview", "Clearpath", "Ironbridge", "Oakmont", "Lakeshore", "Summit Ridge"] as const;

export const ES_STREETS = ["Calle Fresno", "Avenida de los Arcos", "Calle Nogal", "Privada Olmo", "Avenida Insurgentes Sur", "Calle Hidalgo", "Calle Morelos", "Boulevard Las Torres", "Calle Jacarandas", "Avenida Juárez", "Callejón del Sol", "Calle Encino", "Avenida Revolución", "Calle 5 de Mayo"] as const;
export const ES_COLONIAS = ["Jardines del Sur", "Del Valle", "Centro", "Las Américas", "Lomas Verdes", "San Rafael", "La Florida", "Residencial Campestre", "Los Álamos", "Santa María"] as const;
/** City, state abbreviation, CURP state code. */
export const MX_CITIES: readonly (readonly [string, string, string])[] = [
  ["Querétaro", "Qro.", "QT"], ["Guadalajara", "Jal.", "JC"], ["Monterrey", "N.L.", "NL"], ["Puebla", "Pue.", "PL"],
  ["Ciudad de México", "CDMX", "DF"], ["Mérida", "Yuc.", "YN"], ["León", "Gto.", "GT"], ["Tijuana", "B.C.", "BC"],
  ["Morelia", "Mich.", "MN"], ["Oaxaca", "Oax.", "OC"], ["Toluca", "Edo. Méx.", "MC"], ["Veracruz", "Ver.", "VZ"],
];
export const EN_STREETS = ["Juniper Lane", "Harbor Road", "Maple Avenue", "Oak Street", "Cedar Drive", "Willow Court", "Pine Street", "Sunset Boulevard", "Lakeview Drive", "Elm Street"] as const;
export const EN_CITIES: readonly (readonly [string, string])[] = [["Springfield", "IL"], ["Portland", "OR"], ["Austin", "TX"], ["San Diego", "CA"], ["Phoenix", "AZ"], ["Denver", "CO"], ["Tucson", "AZ"], ["El Paso", "TX"]];
