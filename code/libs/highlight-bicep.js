/*
Language: Bicep
Description: Bicep is a domain-specific language for deploying Azure resources declaratively.
Website: https://learn.microsoft.com/azure/azure-resource-manager/bicep/
Category: config
License: MIT
Source inspiration: https://github.com/Azure/bicep/blob/main/src/textmate/bicep.tmlanguage
*/
(function () {
  function bicep(hljs) {
    const KEYWORDS = [
      'targetScope', 'resource', 'module', 'param', 'var', 'output', 'for', 'in', 'if', 'existing', 'import', 'as', 'type', 'with', 'using', 'extends', 'func', 'assert', 'extension', 'metadata'
    ].join(' ');

    const BUILT_INS = [
      'resourceGroup', 'subscription', 'managementGroup', 'tenant', 'deployment', 'environment',
      'reference', 'listKeys', 'list', 'union', 'concat', 'contains', 'empty', 'length', 'first', 'last', 'take', 'skip', 'split', 'join', 'replace', 'substring', 'toLower', 'toUpper', 'trim', 'uniqueString', 'guid', 'newGuid', 'utcNow', 'dateTimeAdd', 'dateTimeToEpoch', 'base64', 'base64ToString', 'json', 'uri', 'uriComponent', 'uriComponentToString', 'format', 'padLeft', 'min', 'max', 'range', 'items', 'objectKeys', 'shallowMerge', 'flatten', 'bool', 'int', 'string', 'array', 'object', 'resourceId', 'subscriptionResourceId', 'tenantResourceId', 'managementGroupResourceId', 'extensionResourceId', 'pickZones'
    ].join(' ');

    const LITERALS = 'true false null';

    const INTERPOLATION = {
      className: 'subst',
      begin: /\$\{/, end: /\}/,
      keywords: { keyword: KEYWORDS, built_in: BUILT_INS, literal: LITERALS },
      contains: ['self']
    };

    const SINGLE_QUOTE_STRING = {
      className: 'string',
      begin: /'/,
      end: /'/,
      contains: [
        { begin: /\\(u\{[0-9A-Fa-f]+\}|n|r|t|\\|'|\$\{)/, className: 'escape' },
        INTERPOLATION
      ]
    };

    const MULTILINE_STRING = {
      className: 'string',
      begin: /\$?'''/,
      end: /'''/,
      contains: [INTERPOLATION]
    };

    return {
      name: 'Bicep',
      aliases: ['bicep', 'bicepparam'],
      keywords: {
        keyword: KEYWORDS,
        built_in: BUILT_INS,
        literal: LITERALS
      },
      contains: [
        hljs.C_LINE_COMMENT_MODE,
        hljs.C_BLOCK_COMMENT_MODE,
        MULTILINE_STRING,
        SINGLE_QUOTE_STRING,
        hljs.NUMBER_MODE,
        {
          className: 'meta',
          begin: /@[A-Za-z_][\w-]*/
        },
        {
          className: 'meta',
          begin: /#[A-Za-z_][\w-]*/
        },
        {
          className: 'function',
          begin: /\b[A-Za-z_][\w]*\s*(?=\()/
        },
        {
          className: 'type',
          begin: /'Microsoft\.[^']+'/
        },
        {
          className: 'attr',
          begin: /\b[A-Za-z_][\w]*\b(?=\s*:)/
        },
        {
          className: 'operator',
          begin: /=>|==|!=|<=|>=|&&|\|\||\?\?|\.{3}|[+\-*/%<>=!?:.]/
        }
      ]
    };
  }

  if (window.hljs) {
    window.hljs.registerLanguage('bicep', bicep);
    window.hljs.registerLanguage('bicepparam', bicep);
  }
})();
