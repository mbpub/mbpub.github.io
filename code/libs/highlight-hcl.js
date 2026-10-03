(function () {
  function hcl(hljs) {
    const KEYWORDS = [
      'resource', 'data', 'module', 'variable', 'output', 'locals', 'terraform', 'provider',
      'provisioner', 'backend', 'dynamic', 'for_each', 'count', 'depends_on', 'lifecycle',
      'connection', 'validation', 'moved', 'import', 'check'
    ];

    const LITERALS = [
      'true', 'false', 'null'
    ];

    const BUILT_INS = [
      'jsonencode', 'jsondecode', 'templatefile', 'file', 'filebase64', 'fileset', 'yamldecode',
      'yamlencode', 'join', 'split', 'replace', 'lookup', 'merge', 'concat', 'flatten', 'compact',
      'coalesce', 'contains', 'keys', 'values', 'length', 'slice', 'range', 'setproduct', 'toset',
      'tolist', 'tomap', 'tonumber', 'tostring', 'try', 'can', 'format', 'formatlist', 'lower',
      'upper', 'trim', 'trimprefix', 'trimsuffix', 'substr', 'element', 'zipmap', 'distinct',
      'sort', 'reverse', 'min', 'max', 'cidrsubnet', 'cidrhost', 'cidrnetmask', 'base64encode',
      'base64decode', 'sha1', 'sha256', 'md5', 'uuid', 'uuidv5', 'timestamp', 'one'
    ];

    return {
      name: 'HCL',
      aliases: ['hcl', 'tf', 'terraform'],
      case_insensitive: false,
      keywords: {
        keyword: KEYWORDS.join(' '),
        literal: LITERALS.join(' '),
        built_in: BUILT_INS.join(' ')
      },
      contains: [
        hljs.COMMENT('#', '$'),
        hljs.COMMENT('//', '$'),
        hljs.COMMENT(/\/\*/, /\*\//),
        {
          className: 'string',
          begin: /<<-?[A-Z0-9_]+/,
          end: /^[A-Z0-9_]+$/,
          multiline: true
        },
        {
          className: 'string',
          begin: /"/,
          end: /"/,
          contains: [
            {
              className: 'subst',
              begin: /\$\{/,
              end: /\}/,
              keywords: {
                keyword: KEYWORDS.join(' '),
                literal: LITERALS.join(' '),
                built_in: BUILT_INS.join(' ')
              }
            }
          ]
        },
        hljs.APOS_STRING_MODE,
        hljs.NUMBER_MODE,
        {
          className: 'attr',
          begin: /\b[a-zA-Z_][\w-]*\b(?=\s*=)/
        },
        {
          className: 'section',
          begin: /\b(resource|data|module|variable|output|locals|terraform|provider)\b\s+"[^"]+"(?:\s+"[^"]+")?/
        },
        {
          className: 'punctuation',
          begin: /[{}()[\],.=]/
        }
      ]
    };
  }

  if (typeof hljs !== 'undefined') {
    hljs.registerLanguage('hcl', hcl);
    hljs.registerLanguage('terraform', hcl);
    hljs.registerLanguage('tf', hcl);
  }
})();
