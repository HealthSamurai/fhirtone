// FHIR R4 search (search.html): parameter types, modifiers, prefixes, paging, includes.
// Each test is one GET written as it goes over the wire — ctx.fns.matchGet(type, query, pattern) — and checks the
// whole answer in one ctx.match. Tests follow the chapters of search.html.
//
// The chart fixture is three patients and two observations under an identifier system of their own
// (http://fhirtone.test/<tag>, a fresh tag per run), so runs never see each other on a shared server:
//   p1 Smith<tag> John  male   1970-01-01 active        o1 → p1  2024-03-01  heart rate 72 /min
//   p2 Smith<tag> Jane  female 1985-06-15 active        o2 → p2  2024-03-02  heart rate 110 /min
//   p3 Smythe<tag> Ann  female 2001-12-31 not active
// "identifier: <system>|" scopes a search to them; "<system>|p1" picks one.
import { suite } from "../suite";

export default suite.defineCase({
  title: "Search: types, modifiers, prefixes, paging, includes",
  spec: "search.html",
  quote: "The response to any search operation is always a list of resources in a Bundle.",

  fixtures: {
    chart: {
      features: ["interaction:Patient.create", "interaction:Observation.create"],
      // a getter: a fresh tag each time the fixture is made; "@p1" becomes "Patient/<id the server gave>"
      get resources() {
        const tag = crypto.randomUUID();
        const system = `http://fhirtone.test/${tag}`;
        const heartRate = {
          coding: [{ system: "http://loinc.org", code: "8867-4", display: "Heart rate" }],
        };
        return {
          p1: {
            resourceType: "Patient",
            identifier: [{ system, value: "p1" }],
            name: [{ family: `Smith${tag}`, given: ["John"] }],
            gender: "male",
            birthDate: "1970-01-01",
            active: true,
          },
          p2: {
            resourceType: "Patient",
            identifier: [{ system, value: "p2" }],
            name: [{ family: `Smith${tag}`, given: ["Jane"] }],
            gender: "female",
            birthDate: "1985-06-15",
            active: true,
          },
          p3: {
            resourceType: "Patient",
            identifier: [{ system, value: "p3" }],
            name: [{ family: `Smythe${tag}`, given: ["Ann"] }],
            gender: "female",
            birthDate: "2001-12-31",
            active: false,
          },
          o1: {
            resourceType: "Observation",
            identifier: [{ system, value: "o1" }],
            status: "final",
            code: heartRate,
            subject: { reference: "@p1" },
            effectiveDateTime: "2024-03-01T10:00:00Z",
            valueQuantity: {
              value: 72,
              unit: "/min",
              system: "http://unitsofmeasure.org",
              code: "/min",
            },
          },
          o2: {
            resourceType: "Observation",
            identifier: [{ system, value: "o2" }],
            status: "final",
            code: heartRate,
            subject: { reference: "@p2" },
            effectiveDateTime: "2024-03-02T10:00:00Z",
            valueQuantity: {
              value: 110,
              unit: "/min",
              system: "http://unitsofmeasure.org",
              code: "/min",
            },
          },
        };
      },
    },
  },

  tests: {
    // ---------------------------------------------------------------- 3.1.1.2 Introduction
    "search-result": {
      title: "[search-result] returns a searchset Bundle",
      spec: "search.html#Introduction",
      quote: "The response to any search operation is always a list of resources in a Bundle.",
      features: ["interaction:Patient.search-type"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          { path: "Patient", query: { identifier: `${p1.identifier[0].system}|p1` } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              type: "searchset",
              entry: [{ search: { mode: "match" }, fullUrl: ctx.is.NotBlank }],
              link: ctx.is.contains({ relation: "self" }),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.3 Handling Errors
    "search-strict": {
      title: "[search-strict] unknown parameter with Prefer: handling=strict is 400",
      spec: "search.html#errors",
      quote:
        "Prefer: handling=strict: Client requests that the server return an error for any unknown or unsupported parameter",
      features: ["interaction:Patient.search-type"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { "fhirtone-no-such-param": "x" },
            headers: { Prefer: "handling=strict" },
          },
          { status: 400 },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.1 Parameters for all resources
    "search-id": {
      title: "[search-id] _id",
      spec: "search.html#id",
      quote:
        "The search parameter _id refers to the logical id of the resource, and can be used when the search context specifies a resource type",
      features: ["interaction:Patient.search-type", "search:Patient.identifier"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          { path: "Patient", query: { _id: p2.id } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p2.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.4 Modifiers
    "search-missing": {
      title: "[search-missing] :missing=true",
      spec: "search.html#modifiers",
      quote:
        "Searching for gender:missing=true will return all the resources that don't have a value for the gender parameter (which usually equates to not having the relevant element in the resource).",
      features: [
        "interaction:Patient.search-type",
        "search:Patient.identifier",
        "search:Patient.birthdate",
      ],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { identifier: `${p1.identifier[0].system}|`, "birthdate:missing": "true" },
          },
          {
            status: 200,
            body: { resourceType: "Bundle", entry: ctx.is.oneOf(ctx.is.Nil, ctx.is.length(0)) },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.5 Prefixes
    "search-prefix.ge-lt": {
      title: "[search-prefix] prefixes ge / lt",
      spec: "search.html#prefix",
      quote: [
        "ge the value for the parameter in the resource is greater or equal to the provided value",
        "lt the value for the parameter in the resource is less than the provided value",
      ],
      features: [
        "interaction:Patient.search-type",
        "search:Patient.birthdate",
        "search:Patient.identifier",
      ],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1, p2, p3 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { birthdate: "ge1985-01-01", identifier: `${p1.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p2.id } }, { resource: { id: p3.id } }]),
            },
          },
        );
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { birthdate: "lt1985-01-01", identifier: `${p1.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p1.id } }]),
            },
          },
        );
      },
    },

    "search-prefix.range": {
      title: "[search-prefix] range by two params (AND)",
      spec: "search.html#prefix",
      quote: [
        "gt the value for the parameter in the resource is greater than the provided value",
        {
          text: "the server is expected to respond only with results which match both values.",
          spec: "search.html#combining",
        },
      ],
      features: [
        "interaction:Patient.search-type",
        "search:Patient.birthdate",
        "search:Patient.identifier",
      ],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { birthdate: ["gt1980", "lt2000"], identifier: `${p2.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p2.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.7 date
    "search-date.day": {
      title: "[search-date] eq by day",
      spec: "search.html#date",
      quote: "A date parameter searches on a date/time or period.",
      features: [
        "interaction:Patient.search-type",
        "search:Patient.birthdate",
        "search:Patient.identifier",
      ],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { birthdate: "1985-06-15", identifier: `${p2.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p2.id } }]),
            },
          },
        );
      },
    },

    "search-date.year": {
      title: "[search-date] eq by year is a range",
      spec: "search.html#date",
      quote: [
        "A date parameter searches on a date/time or period.",
        {
          text: "eq the value for the parameter in the resource is equal to the provided value the range of the search value fully contains the range of the target value",
          spec: "search.html#prefix",
        },
      ],
      features: [
        "interaction:Patient.search-type",
        "search:Patient.birthdate",
        "search:Patient.identifier",
      ],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { birthdate: "1985", identifier: `${p2.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p2.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.8 string
    "search-string.case": {
      title: "[search-string] default match is prefix, case-insensitive",
      spec: "search.html#string",
      quote:
        "By default, a field matches a string query if the value of the field equals or starts with the supplied parameter value, after both have been normalized by case and combining characters.",
      features: ["interaction:Patient.search-type", "search:Patient.family"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1, p2 } = ctx.fixtures.chart;
        // "Smith<tag>" asked as "smith<tag>"
        await ctx.fns.matchGet(
          { path: "Patient", query: { family: p1.name[0].family.toLowerCase() } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p1.id } }, { resource: { id: p2.id } }]),
            },
          },
        );
      },
    },

    "search-string.prefix": {
      title: "[search-string] prefix of a longer name matches",
      spec: "search.html#string",
      quote:
        "By default, a field matches a string query if the value of the field equals or starts with the supplied parameter value, after both have been normalized by case and combining characters.",
      features: ["interaction:Patient.search-type", "search:Patient.family"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p3 } = ctx.fixtures.chart;
        // "Smythe<tag>" asked by its first 9 letters: "Smythe" + 3 of the tag
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: {
              family: p3.name[0].family.slice(0, 9),
              identifier: `${p3.identifier[0].system}|`,
            },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p3.id } }]),
            },
          },
        );
      },
    },

    "search-string-exact": {
      title: "[search-string-exact] :exact is case-sensitive full match",
      spec: "search.html#string",
      quote:
        "The :exact modifier returns results that match the entire supplied parameter, including casing and accents.",
      features: ["interaction:Patient.search-type", "search:Patient.family"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1, p2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          { path: "Patient", query: { "family:exact": p1.name[0].family } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p1.id } }, { resource: { id: p2.id } }]),
            },
          },
        );
        await ctx.fns.matchGet(
          { path: "Patient", query: { "family:exact": p1.name[0].family.toLowerCase() } },
          {
            status: 200,
            body: { resourceType: "Bundle", entry: ctx.is.oneOf(ctx.is.Nil, ctx.is.length(0)) },
          },
        );
      },
    },

    "search-string-contains": {
      title: "[search-string-contains] :contains matches the middle",
      spec: "search.html#string",
      quote:
        "The :contains modifier returns results that include the supplied parameter value anywhere within the field being searched.",
      features: ["interaction:Patient.search-type", "search:Patient.family"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p3 } = ctx.fixtures.chart;
        // "Smythe<tag>" without its first two letters: "ythe<tag>"
        await ctx.fns.matchGet(
          { path: "Patient", query: { "family:contains": p3.name[0].family.slice(2) } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p3.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.10 token
    "search-token.identifier": {
      title: "[search-token] identifier system|value",
      spec: "search.html#token",
      quote:
        "[parameter]=[system]|[code]: the value of [code] matches a Coding.code or Identifier.value, and the value of [system] matches the system property of the Identifier or Coding",
      features: ["interaction:Patient.search-type", "search:Patient.identifier"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          { path: "Patient", query: { identifier: `${p2.identifier[0].system}|p2` } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p2.id } }]),
            },
          },
        );
      },
    },

    "search-token.gender": {
      title: "[search-token] code without system (gender) AND identifier system|",
      spec: "search.html#token",
      quote: [
        "A token type is a parameter that provides a close to exact match search on a string of characters, potentially scoped by a URI.",
        "[parameter]=[system]|: any element where the value of [system] matches the system property of the Identifier or Coding",
      ],
      features: [
        "interaction:Patient.search-type",
        "search:Patient.gender",
        "search:Patient.identifier",
      ],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p2, p3 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { gender: "female", identifier: `${p2.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p2.id } }, { resource: { id: p3.id } }]),
            },
          },
        );
      },
    },

    "search-token-not": {
      title: "[search-token-not] :not modifier",
      spec: "search.html#token",
      quote:
        ":not Reverse the code matching described in the paragraph above: return all resources that do not have a matching item.",
      features: [
        "interaction:Patient.search-type",
        "search:Patient.gender",
        "search:Patient.identifier",
      ],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { "gender:not": "female", identifier: `${p1.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p1.id } }]),
            },
          },
        );
      },
    },

    "search-token.active": {
      title: "[search-token] boolean token (active=false)",
      spec: "search.html#token",
      quote:
        "A token type is a parameter that provides a close to exact match search on a string of characters, potentially scoped by a URI.",
      features: [
        "interaction:Patient.search-type",
        "search:Patient.active",
        "search:Patient.identifier",
      ],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p3 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { active: "false", identifier: `${p3.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p3.id } }]),
            },
          },
        );
      },
    },

    "search-token.code": {
      title: "[search-token] token code system|code",
      spec: "search.html#token",
      quote:
        "[parameter]=[system]|[code]: the value of [code] matches a Coding.code or Identifier.value, and the value of [system] matches the system property of the Identifier or Coding",
      features: ["interaction:Observation.search-type", "search:Observation.code"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { o1, o2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Observation",
            query: { code: "http://loinc.org|8867-4", identifier: `${o1.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: o1.id } }, { resource: { id: o2.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.11 quantity
    "search-quantity": {
      title: "[search-quantity] quantity with prefix gt",
      spec: "search.html#quantity",
      quote: "A quantity parameter searches on the Quantity data type.",
      features: ["interaction:Observation.search-type", "search:Observation.value-quantity"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { o2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Observation",
            query: { "value-quantity": "gt100", identifier: `${o2.identifier[0].system}|` },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: o2.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.12 reference
    "search-reference": {
      title: "[search-reference] reference by subject",
      spec: "search.html#reference",
      quote: "A reference parameter refers to references between resources.",
      features: ["interaction:Observation.search-type", "search:Observation.subject"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1, o1 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          { path: "Observation", query: { subject: `Patient/${p1.id}` } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: o1.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.15 Chained parameters
    "search-chain": {
      title: "[search-chain] chained: subject:Patient.gender",
      spec: "search.html#chaining",
      quote:
        'In order to save a client from performing a series of search operations, reference parameters may be "chained" by appending them with a period (.) followed by the name of a search parameter defined for the target resource.',
      features: ["interaction:Observation.search-type", "search:Observation.subject"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { o2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Observation",
            query: {
              "subject:Patient.gender": "female",
              identifier: `${o2.identifier[0].system}|`,
            },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: o2.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.16 Reverse Chaining
    "search-has": {
      title: "[search-has] _has reverse chain",
      spec: "search.html#has",
      quote:
        "The _has parameter provides limited support for reverse chaining - that is, selecting resources based on the properties of resources that refer to them (instead of chaining, above, where resources can be selected based on the properties of resources that they refer to).",
      features: ["interaction:Observation.search-type"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: {
              "_has:Observation:subject:value-quantity": "gt100",
              identifier: `${p2.identifier[0].system}|`,
            },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p2.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.4.17 Composite search parameters (combining)
    "search-or": {
      title: "[search-or] OR with comma",
      spec: "search.html#combining",
      quote:
        "If, instead, the search is to find patients that speak either language, then this is a single parameter with multiple values, separated by a ,.",
      features: ["interaction:Patient.search-type", "search:Patient.identifier"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1, p3 } = ctx.fixtures.chart;
        const system = p1.identifier[0].system;
        await ctx.fns.matchGet(
          { path: "Patient", query: { identifier: `${system}|p1,${system}|p3` } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([{ resource: { id: p1.id } }, { resource: { id: p3.id } }]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.5.1 Sorting
    "search-sort": {
      title: "[search-sort] _sort by birthdate descending",
      spec: "search.html#_sort",
      quote:
        "The prefix indicates decreasing order; in its absence, the parameter is applied in increasing order.",
      features: [
        "interaction:Patient.search-type",
        "search:Patient.identifier",
        "search:Patient.birthdate",
      ],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1, p2, p3 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { identifier: `${p1.identifier[0].system}|`, _sort: "-birthdate" },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.all(ctx.is.length(3), [
                { resource: { id: p3.id } },
                { resource: { id: p2.id } },
                { resource: { id: p1.id } },
              ]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.5.3 Page Count
    "search-paging": {
      title: "[search-paging] _count and next link",
      spec: "search.html#count",
      quote:
        "For a simple RESTful search, the page links are contained in the returned bundle as links.",
      features: ["interaction:Patient.search-type", "search:Patient.identifier"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1 } = ctx.fixtures.chart;
        const first = await ctx.fns.matchGet(
          { path: "Patient", query: { identifier: `${p1.identifier[0].system}|`, _count: 2 } },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.length(2),
              link: ctx.is.contains({ relation: "next", url: ctx.is.NotBlank }),
            },
          },
        );
        const next = first.body.link.find((l: { relation: string }) => l.relation === "next").url;
        await ctx.fns.matchGet({ path: next }, { status: 200, body: { entry: ctx.is.length(1) } });
      },
    },

    "search-summary": {
      title: "[search-summary] _summary=count gives total and no entries",
      spec: "search.html#count",
      quote:
        "_summary=count: the server returns a bundle that reports the total number of resources that match in Bundle.total, but with no entries, and no prev/next/last links.",
      features: ["interaction:Patient.search-type", "search:Patient.identifier"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { identifier: `${p1.identifier[0].system}|`, _summary: "count" },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              total: 3,
              entry: ctx.is.oneOf(ctx.is.Nil, ctx.is.length(0)),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.5.4 Including other resources
    "search-include.forward": {
      title: "[search-include] _include Observation:subject",
      spec: "search.html#include",
      quote:
        "Clients may request that the engine return resources related to the search results, in order to reduce the overall network delay of repeated retrievals of related resources.",
      features: ["interaction:Observation.search-type", "search:Observation._include"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { o1, p1 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Observation",
            query: { identifier: `${o1.identifier[0].system}|o1`, _include: "Observation:subject" },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([
                { resource: { resourceType: "Observation", id: o1.id }, search: { mode: "match" } },
                { resource: { resourceType: "Patient", id: p1.id }, search: { mode: "include" } },
              ]),
            },
          },
        );
      },
    },

    "search-include.reverse": {
      title: "[search-include] _revinclude on Patient",
      spec: "search.html#revinclude",
      quote:
        "This is known as a reverse include, and is specified by providing a _revinclude parameter.",
      features: ["interaction:Observation.search-type", "search:Patient._revinclude"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { o2, p2 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: {
              identifier: `${p2.identifier[0].system}|p2`,
              _revinclude: "Observation:subject",
            },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: ctx.is.unordered([
                { resource: { resourceType: "Observation", id: o2.id } },
                { resource: { resourceType: "Patient", id: p2.id } },
              ]),
            },
          },
        );
      },
    },

    // ---------------------------------------------------------------- 3.1.1.5.9 Elements
    "search-elements": {
      title: "[search-elements] _elements limits returned elements",
      spec: "search.html#elements",
      quote:
        "a client can request a specific set of elements be returned as part of a resource in the search results using the _elements parameter",
      features: ["interaction:Patient.search-type", "search:Patient.identifier"],
      fixtures: ["chart"],
      readOnly: true,
      test: async ctx => {
        const { p1 } = ctx.fixtures.chart;
        await ctx.fns.matchGet(
          {
            path: "Patient",
            query: { identifier: `${p1.identifier[0].system}|p1`, _elements: "gender" },
          },
          {
            status: 200,
            body: {
              resourceType: "Bundle",
              entry: [{ resource: { gender: "male", birthDate: ctx.is.Undefined } }],
            },
          },
        );
      },
    },
  },
});
