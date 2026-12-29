import * as kysely from 'kysely';
import { jsonArrayFrom, jsonObjectFrom } from 'kysely/helpers/postgres';
import * as z from 'zod';
import '../state.js';

export type { Generated } from 'kysely';

/** Schemas by table and column. They parse what Postgres returns, and encode what is sent to it. */
export type ColumnSchemas = Record<string, Record<string, z.ZodType>>;

/** What can be written to a column, which leaves out the input of schemas that take anything */
type Writable<T extends z.ZodType> = z.output<T> | (unknown extends z.input<T> ? never : z.input<T>);

type BoundColumn<Raw, T extends z.ZodType> = kysely.ColumnType<
	z.output<T> | Extract<kysely.SelectType<Raw>, null>,
	Writable<T> | Extract<kysely.InsertType<Raw>, null | undefined>,
	Writable<T> | Extract<kysely.UpdateType<Raw>, null>
>;

/** The tables in `Tables` with the types of their bound columns */
export type WithColumns<Tables, Schemas extends ColumnSchemas> = {
	[T in keyof Tables]: T extends keyof Schemas
		? { [C in keyof Tables[T]]: C extends keyof Schemas[T] ? BoundColumn<Tables[T][C], Schemas[T][C]> : Tables[T][C] }
		: Tables[T];
};

interface Column {
	table: string;
	name: string;
	schema: z.ZodType;
}

type Columns = Map<string, Column | Rows>;

/** Rows in JSON from `jsonArrayFrom` or `jsonObjectFrom` */
interface Rows {
	columns: Columns;
}

const tables = new Map<string, Columns>();

/**
 * Use Zod schemas for columns in every query made with Kysely, except for inside raw SQL.
 * `null` is handled separately, so schemas should not be nullable.
 * Written values can be the output of a schema or its input, and are treated as output if they could be either.
 */
export function bindColumns(schemas: ColumnSchemas): void {
	for (const [table, columns] of Object.entries(schemas)) {
		const bound = tables.get(table) ?? new Map<string, Column>();
		for (const [name, schema] of Object.entries(columns)) bound.set(name, { table, name, schema });
		tables.set(table, bound);
	}
}

/** A `bytea` column used as a hexadecimal string */
export function hexBytes() {
	// Bytes are text in JSON made by the database
	return z.codec(z.union([z.instanceof(Uint8Array), z.string().startsWith('\\x')]), z.hex(), {
		decode: bytes => (typeof bytes == 'string' ? bytes.slice(2) : bytes.toHex()),
		encode: text => Uint8Array.fromHex(text),
	});
}

/** A `json` or `jsonb` column */
export function json<const T extends z.ZodType>(schema: T) {
	return z.codec(z.custom<z.input<T>>(), schema, {
		decode: value => value,
		encode: value => JSON.stringify(value) as z.input<T>,
	});
}

function parseRow(columns: Columns, row: Record<string, unknown>): void {
	for (const [name, column] of columns) if (name in row) row[name] = parse(column, row[name]);
}

function parse(column: Column | Rows, value: unknown): unknown {
	if (value === null || value === undefined) return value;

	if ('columns' in column) {
		for (const row of Array.isArray(value) ? value : [value]) parseRow(column.columns, row);
		return value;
	}

	const { table, name, schema } = column;
	const { data, error } = schema.safeParse(value);
	if (error) throw new Error(`Invalid value in database column ${table}.${name}: ${z.prettifyError(error)}`, { cause: error });
	return data;
}

function encode(column: Column | Rows, value: unknown): unknown {
	if (value === null || value === undefined) return value;
	if ('columns' in column) throw unsupported(column, 'to compare JSON made by the database');

	const { table, name, schema } = column;
	const { data, error } = z.safeEncode(schema, value as never);
	if (!error) return data;

	const input = schema.safeParse(value);
	if (input.success) return z.encode(schema, input.data as never);
	throw new Error(`Invalid value for database column ${table}.${name}: ${z.prettifyError(error)}`, { cause: error });
}

interface Output {
	name?: string;
	column?: Column | Rows;
	/** Whether this is from selecting every column of a table, so its position is not known */
	unordered?: boolean;
}

/** What names refer to in part of a query */
interface Scope {
	parent?: Scope;
	/** The columns of tables, by alias */
	sources: Map<string, Columns>;
	/** The columns of common table expressions */
	expressions: Map<string, Columns>;
	/** The columns of the table being written to */
	target?: Columns;
}

const none: Columns = new Map();

/** Operators with operands that have the same type */
const comparisons = new Set<string>([
	...['=', '==', '!=', '<>', '>', '>=', '<', '<=', 'in', 'not in', 'is', 'is not'],
	...['is distinct from', 'is not distinct from', 'between', 'between symmetric'],
]);

/** Operators with results that may have the same type as an operand */
const calculations = new Set<string>(['+', '-', '*', '/', '%', '^', '&', '|', '#', '<<', '>>', '||']);

/** The SQL of `jsonArrayFrom` and `jsonObjectFrom` without the query they are given */
const jsonHelpers = new Set(
	[jsonArrayFrom, jsonObjectFrom].map(helper => {
		const node = helper(kysely.sql`query`).toOperationNode();
		return kysely.RawNode.is(node) ? node.sqlFragments.join('') : '';
	})
);

const jsonFunctions = ['json_agg', 'jsonb_agg', 'to_json', 'to_jsonb', 'row_to_json'];

type Query = kysely.SelectQueryNode | kysely.InsertQueryNode | kysely.UpdateQueryNode | kysely.DeleteQueryNode;

const queryKinds = ['SelectQueryNode', 'InsertQueryNode', 'UpdateQueryNode', 'DeleteQueryNode'];

function isQuery(node: kysely.OperationNode): node is Query {
	return queryKinds.includes(node.kind);
}

function withoutParens(node: kysely.OperationNode): kysely.OperationNode {
	return kysely.ParensNode.is(node) ? withoutParens(node.node) : node;
}

function operatorOf({ operator }: kysely.BinaryOperationNode): string {
	return kysely.OperatorNode.is(operator) ? operator.operator : '';
}

function tableName({ table: { schema, identifier } }: kysely.TableNode): string {
	return schema && schema.name != 'public' ? `${schema.name}.${identifier.name}` : identifier.name;
}

function* columnsIn(column: Column | Rows): Generator<Column> {
	if (!('columns' in column)) yield column;
	else for (const inner of column.columns.values()) yield* columnsIn(inner);
}

function unsupported(column: Column | Rows, use: string): Error {
	const [{ table, name }] = columnsIn(column);
	return new Error(`Database column ${table}.${name} has a schema, so it can not be used ${use}`);
}

function columnsOfTable(node: kysely.TableNode, scope: Scope): Columns {
	const name = tableName(node);
	for (let current: Scope | undefined = node.table.schema ? undefined : scope; current; current = current.parent) {
		const columns = current.expressions.get(name);
		if (columns) return columns;
	}
	return tables.get(name) ?? none;
}

/** When outputs have the same name, the last one is used, like with node-postgres */
function toColumns(outputs: Output[]): Columns {
	const columns: Columns = new Map();
	for (const { name, column } of outputs) {
		if (!name) continue;
		if (column) columns.set(name, column);
		else columns.delete(name);
	}
	return columns;
}

function addSource(node: kysely.OperationNode, scope: Scope): Columns {
	if (kysely.ListNode.is(node)) {
		for (const item of node.items) addSource(item, scope);
		return none;
	}

	const source = withoutParens(kysely.AliasNode.is(node) ? node.node : node);
	let name = kysely.AliasNode.is(node) && kysely.IdentifierNode.is(node.alias) ? node.alias.name : undefined,
		columns = none;

	if (kysely.TableNode.is(source)) {
		name ??= tableName(source);
		columns = columnsOfTable(source, scope);
	} else if (isQuery(source)) columns = toColumns(outputsOf(source, scope));

	if (name) scope.sources.set(name, columns);
	return columns;
}

function columnsOfExpression({ name, expression }: kysely.CommonTableExpressionNode, scope: Scope): Columns {
	const query = withoutParens(expression);
	if (!isQuery(query)) return none;

	const outputs = outputsOf(query, scope);
	if (!name.columns) return toColumns(outputs);

	const unordered = outputs.find(output => output.unordered);
	if (unordered) throw unsupported(unordered.column!, 'when selecting every column in a `with` that names its columns');
	return toColumns(name.columns.map(({ column }, i) => ({ name: column.name, column: outputs[i]?.column })));
}

function openScope(node: Query, parent?: Scope): Scope {
	const scope: Scope = { parent, sources: new Map(), expressions: new Map() };

	for (const expression of node.with?.expressions ?? [])
		scope.expressions.set(tableName(expression.name.table), columnsOfExpression(expression, scope));

	if (node.kind == 'InsertQueryNode') {
		if (node.into) scope.target = addSource(node.into, scope);
		return scope;
	}

	if (node.kind == 'UpdateQueryNode' && node.table) scope.target = addSource(node.table, scope);
	if (node.kind == 'DeleteQueryNode') for (const table of node.using?.tables ?? []) addSource(table, scope);
	for (const source of node.from?.froms ?? []) addSource(source, scope);
	for (const join of node.joins ?? []) addSource(join.table, scope);
	return scope;
}

function columnOf({ table, column }: kysely.ReferenceNode, scope: Scope): Column | Rows | undefined {
	if (!kysely.ColumnNode.is(column)) return;
	const { name } = column.column;

	if (table) {
		const alias = tableName(table);
		for (let current: Scope | undefined = scope; current; current = current.parent) {
			const columns = current.sources.get(alias);
			if (columns) return columns.get(name);
		}
		return;
	}

	for (const columns of scope.sources.values()) if (columns.has(name)) return columns.get(name);

	for (let outer = scope.parent; outer; outer = outer.parent)
		for (const columns of outer.sources.values())
			if (columns.has(name)) throw unsupported(columns.get(name)!, `in a subquery where \`${name}\` does not include a table name`);
}

/** The column an expression has the values of */
function columnOfValue(value: kysely.OperationNode, scope: Scope): Column | Rows | undefined {
	const node = withoutParens(value);

	if (isQuery(node)) return outputsOf(node, scope)[0]?.column;

	const refuse = (use: string, ...nodes: (kysely.OperationNode | undefined)[]) => {
		for (const child of nodes) {
			const column = child && columnOfValue(child, scope);
			if (column) throw unsupported(column, use);
		}
	};

	const refuseJSON = (nodes: readonly kysely.OperationNode[]) => {
		for (const child of nodes.map(withoutParens)) {
			const columns = kysely.TableNode.is(child)
				? scope.sources.get(tableName(child))
				: isQuery(child) && toColumns(outputsOf(child, scope));
			for (const column of columns ? columns.values() : []) throw unsupported(column, 'in JSON made by the database');
			if (!columns) refuse('in JSON made by the database', child);
		}
	};

	if (kysely.ReferenceNode.is(node)) return columnOf(node, scope);
	if (kysely.RawNode.is(node) && jsonHelpers.has(node.sqlFragments.join('')) && isQuery(node.parameters[0])) {
		const columns = toColumns(outputsOf(node.parameters[0], scope));
		return columns.size ? { columns } : undefined;
	}
	if (kysely.JSONReferenceNode.is(node)) refuse('by selecting part of its JSON', node.reference);
	else if (kysely.CaseNode.is(node)) refuse('in a selected `case`', ...(node.when ?? []).map(when => when.result), node.else);
	else if (kysely.BinaryOperationNode.is(node)) {
		if (calculations.has(operatorOf(node))) refuse(`with \`${operatorOf(node)}\``, node.leftOperand, node.rightOperand);
	} else if (kysely.AggregateFunctionNode.is(node)) {
		if (node.func == 'min' || node.func == 'max') return node.aggregated[0] && columnOfValue(node.aggregated[0], scope);
		if (jsonFunctions.includes(node.func)) refuseJSON(node.aggregated);
	} else if (kysely.FunctionNode.is(node)) {
		if (jsonFunctions.includes(node.func)) refuseJSON(node.arguments);
		else if (node.func == 'coalesce') refuse('in a selected `coalesce`', ...node.arguments);
	} else if (kysely.RawNode.is(node) && jsonFunctions.some(name => node.sqlFragments.some(text => text.includes(name + '('))))
		refuseJSON(node.parameters);
}

function outputsOfSelection(selection: kysely.OperationNode, scope: Scope): Output[] {
	const every = (columns: Columns = none) => [...columns].map(([name, column]) => ({ name, column, unordered: true }));

	if (kysely.SelectAllNode.is(selection)) return [...scope.sources.values()].flatMap(every);

	if (kysely.ReferenceNode.is(selection)) {
		if (kysely.ColumnNode.is(selection.column)) return [{ name: selection.column.column.name, column: columnOf(selection, scope) }];
		return every(selection.table && scope.sources.get(tableName(selection.table)));
	}

	if (!kysely.AliasNode.is(selection)) return [{ column: columnOfValue(selection, scope) }];

	const name = kysely.IdentifierNode.is(selection.alias) ? selection.alias.name : undefined;
	return [{ name, column: columnOfValue(selection.node, scope) }];
}

/** What the rows of a query have. Set operations use the names from the first query. */
function outputsOf(node: Query, parent?: Scope, scope: Scope = openScope(node, parent)): Output[] {
	const selections = node.kind == 'SelectQueryNode' ? node.selections : node.returning?.selections;
	return (selections ?? []).flatMap(({ selection }) => outputsOfSelection(selection, scope));
}

function encodeOperand(column: Column | Rows, node: kysely.OperationNode): kysely.OperationNode {
	switch (node.kind) {
		case 'ValueNode':
			return { ...node, value: encode(column, (node as kysely.ValueNode).value) } as kysely.ValueNode;
		case 'PrimitiveValueListNode':
			return kysely.PrimitiveValueListNode.create((node as kysely.PrimitiveValueListNode).values.map(value => encode(column, value)));
		case 'ValueListNode':
			return kysely.ValueListNode.create((node as kysely.ValueListNode).values.map(value => encodeOperand(column, value)));
		case 'AndNode': {
			const { left, right } = node as kysely.AndNode;
			return kysely.AndNode.create(encodeOperand(column, left), encodeOperand(column, right));
		}
		case 'CaseNode':
			throw unsupported(column, 'with a `case`');
		case 'FunctionNode':
			throw unsupported(column, `with \`${(node as kysely.FunctionNode).func}\``);
		default:
			return node;
	}
}

class ColumnEncoder extends kysely.OperationNodeTransformer {
	protected scope?: Scope;

	protected within<const T extends Query>(node: T, transform: () => T): T {
		const outer = this.scope;
		this.scope = openScope(node, outer);
		try {
			return transform();
		} finally {
			this.scope = outer;
		}
	}

	protected override transformSelectQuery(node: kysely.SelectQueryNode, queryId: kysely.QueryId): kysely.SelectQueryNode {
		return this.within(node, () => {
			if (node.setOperations) this.checkSetOperations(node, node.setOperations);
			return super.transformSelectQuery(node, queryId);
		});
	}

	/** @throws if the queries would need different schemas */
	protected checkSetOperations(node: kysely.SelectQueryNode, operations: readonly kysely.SetOperationNode[]): void {
		const columnsOf = (outputs: Output[]) => new Set(outputs.flatMap(({ column }) => (column ? [...columnsIn(column)] : [])));
		const expected = columnsOf(outputsOf(node, undefined, this.scope));

		for (const { operator, expression } of operations) {
			const query = withoutParens(expression);
			const [different] = expected.symmetricDifference(columnsOf(isQuery(query) ? outputsOf(query, this.scope) : []));
			if (different) throw unsupported(different, `in only one side of a \`${operator}\``);
		}
	}

	protected override transformInsertQuery(node: kysely.InsertQueryNode, queryId: kysely.QueryId): kysely.InsertQueryNode {
		return this.within(node, () => {
			const result = super.transformInsertQuery(node, queryId);
			const { target = none } = this.scope!;
			const { columns = [], values } = result;
			if (!target.size || !values || !kysely.ValuesNode.is(values)) return result;

			const bound = columns.map(({ column }) => target.get(column.name));
			const rows = values.values.map(row =>
				kysely.PrimitiveValueListNode.is(row)
					? kysely.PrimitiveValueListNode.create(row.values.map((value, i) => (bound[i] ? encode(bound[i], value) : value)))
					: kysely.ValueListNode.create(row.values.map((value, i) => (bound[i] ? encodeOperand(bound[i], value) : value)))
			);
			return { ...result, values: kysely.ValuesNode.create(rows) };
		});
	}

	protected override transformUpdateQuery(node: kysely.UpdateQueryNode, queryId: kysely.QueryId): kysely.UpdateQueryNode {
		return this.within(node, () => super.transformUpdateQuery(node, queryId));
	}

	protected override transformDeleteQuery(node: kysely.DeleteQueryNode, queryId: kysely.QueryId): kysely.DeleteQueryNode {
		return this.within(node, () => super.transformDeleteQuery(node, queryId));
	}

	protected override transformMergeQuery(node: kysely.MergeQueryNode, queryId: kysely.QueryId): kysely.MergeQueryNode {
		const { into } = node;
		const table = kysely.AliasNode.is(into) ? into.node : into;
		const [column] = (kysely.TableNode.is(table) && tables.get(tableName(table))?.values()) || [];
		if (column) throw unsupported(column, 'with `merge`');
		return super.transformMergeQuery(node, queryId);
	}

	protected override transformColumnUpdate(node: kysely.ColumnUpdateNode, queryId: kysely.QueryId): kysely.ColumnUpdateNode {
		const result = super.transformColumnUpdate(node, queryId);
		const target = kysely.ReferenceNode.is(node.column) ? node.column.column : node.column;
		const column = kysely.ColumnNode.is(target) && this.scope?.target?.get(target.column.name);
		return column ? { ...result, value: encodeOperand(column, result.value) } : result;
	}

	protected override transformBinaryOperation(node: kysely.BinaryOperationNode, queryId: kysely.QueryId): kysely.BinaryOperationNode {
		const result = super.transformBinaryOperation(node, queryId);
		if (!this.scope || !comparisons.has(operatorOf(node))) return result;

		const { leftOperand, rightOperand } = result;
		const left = this.columnOfOperand(leftOperand, this.scope),
			right = this.columnOfOperand(rightOperand, this.scope);

		return {
			...result,
			leftOperand: right ? encodeOperand(right, leftOperand) : leftOperand,
			rightOperand: left ? encodeOperand(left, rightOperand) : rightOperand,
		};
	}

	protected columnOfOperand(node: kysely.OperationNode, scope: Scope): Column | Rows | undefined {
		if (kysely.ReferenceNode.is(node)) return columnOf(node, scope);
		if (!kysely.TupleNode.is(node)) return;
		const column = node.values.map(value => this.columnOfOperand(value, scope)).find(column => !!column);
		if (column) throw unsupported(column, 'in a tuple');
	}
}

/** Uses the schemas from `bindColumns` for the parameters and results of queries */
export class ColumnsPlugin implements kysely.KyselyPlugin {
	protected readonly results = new WeakMap<kysely.QueryId, Columns>();

	transformQuery({ node, queryId }: kysely.PluginTransformQueryArgs): kysely.RootOperationNode {
		if (isQuery(node)) {
			const columns = toColumns(outputsOf(node));
			if (columns.size) this.results.set(queryId, columns);
		}
		return new ColumnEncoder().transformNode(node, queryId);
	}

	// oxlint-disable-next-line typescript/require-await
	async transformResult({ result, queryId }: kysely.PluginTransformResultArgs): Promise<kysely.QueryResult<kysely.UnknownRow>> {
		const columns = this.results.get(queryId);
		if (columns) for (const row of result.rows) parseRow(columns, row);
		return result;
	}
}
