export default {
    type: "string",
    default: "",
    env: "FHIRTONE_PROJECT",
    title: "Default fhirtone project",
    description: "Folder with fhirtone.config.ts used when a fhirtone function or page gets no project and the calling agent's workspace has no fhirtone.config.ts. Empty: the fhirtone checkout this plugin lives in.",
};
