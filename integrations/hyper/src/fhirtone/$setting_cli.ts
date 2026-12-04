export default {
    type: "string",
    default: "",
    env: "FHIRTONE_CLI",
    title: "fhirtone CLI",
    description: "How the fhirtone functions start the CLI: a path to the fhirtone binary, or to src/cli.ts of a fhirtone checkout (run with the Bun of this server). Empty: src/cli.ts of the checkout this plugin lives in, else fhirtone from PATH.",
};
