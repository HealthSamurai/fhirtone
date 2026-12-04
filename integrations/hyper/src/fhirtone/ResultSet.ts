/** What `fhirtone results --json` answers: the run it read (a real id even for latest), its counts and the selected results. */
export type ResultSet = {
    run: string;
    status: string;
    startedAt: string;
    filter: { suite?: string[]; server?: string[]; status?: string[] };
    counts: Record<string, number>;
    results: types.fhirtone.Result[];
};
