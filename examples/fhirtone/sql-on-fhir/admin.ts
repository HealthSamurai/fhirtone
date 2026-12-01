// Module-level admin interface: things SQL on FHIR tests need that the spec does not standardise.
// A server implements it in fhirtone/servers/<server>/sql-on-fhir.ts. Every method optional.
export interface SofAdmin {
  /** Make a ViewDefinition / Library resolvable by subjectReference / subjectCanonical. */
  storeDefinition?(res: { resourceType: "ViewDefinition" | "Library"; id: string; url?: string }): Promise<void>;
  /** Preload a named dataset that tests expect to be there (e.g. 100 Synthea patients). */
  dataset?(name: "synthea-100"): Promise<void>;
}
