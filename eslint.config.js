import ts from 'typescript-eslint'
export default [{files:['**/*.{js,tsx}'],languageOptions:{parser:ts.parser},rules:{'no-unreachable':'error','no-dupe-keys':'error','no-constant-binary-expression':'error','no-func-assign':'error','no-duplicate-case':'error'}}]
