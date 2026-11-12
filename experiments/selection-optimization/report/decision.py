#!/usr/bin/env python3
"""Present verified report tables; never read an active matrix or measure work."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import sys


def read(path):
    return json.loads(Path(path).read_bytes())


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def display(value):
    return 'null' if value is None else f'{value:.7g}'


def interval(values):
    return 'null' if values is None else '–'.join(display(value) for value in values)


def table(lines, headers, rows):
    lines.extend(['| '+' | '.join(headers)+' |','| '+' | '.join(['---']*len(headers))+' |'])
    for row in rows:
        lines.append('| '+' | '.join(str(value).replace('|','\\|').replace('\n',' ') for value in row)+' |')
    lines.append('')


def present(data):
    summary_path, directory = Path(data['summary']), Path(data['tableDirectory'])
    summary = read(summary_path)
    comparisons = read(directory/'comparisons.json')
    backends = read(directory/'backend-comparisons.json')
    for comparison in comparisons + backends:
        if comparison['status'].startswith('unresolved') and comparison['resolvedBreakEvenRangeQueries'] is not None:
            raise ValueError('unresolved comparison cannot expose finite break-even')
    coverage = summary['coverage']
    lines = ['# SO09 generated decision tables', '',
             '**SYNTHETIC CLI presentation fixture; not performance evidence.**' if summary.get('syntheticFixture') else '**Actual frozen SO09 raw-derived evidence; not independent parent acceptance.**',
             '', 'Retain compatible production behavior. An expansion signal is not a production, backend or language approval.',
             'All comparisons use completed fresh-query work, not handle/kernel/gather-only timings. Methodology: report/methodology.md.', '',
             '## Input identities', '', f'- Summary: `{summary_path}`; SHA256 `{digest(summary_path)}`.',
             f'- Frozen protocol SHA256: `{summary["protocolSha256"]}`.', f'- Retained artifact SHA256: `{summary["artifactSha256"]}`.', '',
             '## Actual readback coverage', '']
    table(lines,['Metric','Count'],[[key,json.dumps(value,separators=(',',':'))] for key,value in coverage.items()])
    setup_groups = defaultdict(list)
    for runtime in read(directory/'setup.json'):
        setup_groups[tuple(runtime[key] for key in ['engine','backend','size','candidate'])].append(runtime)
    lines.extend(['## Startup, preparation and added columns', '',
                  'Ranges are separate runtime observations in milliseconds, not summed diagnostic phases. Preparation wall is primary; phases are nonadditive.',
                  'Startup sums only the recorded import/module or launch/page/import/fetch+compile observations. Node OS launch and globally cold caches are not isolated.',
                  'Output allocation records, index/encoding/ownership diagnostics and disposal remain separately retained in setup.json.', ''])
    setup_rows = []
    for key,runtimes in sorted(setup_groups.items()):
        values = [sum(r['startup'].values()) for r in runtimes]
        prep = [r['preparationWallMs'] for r in runtimes]
        columns = [r['preparation'].get('consumerColumnsMs',0) for r in runtimes]
        added = sorted({r['preparation']['consumerColumnBytes'] for r in runtimes})
        reused = sorted({r['preparation']['consumerColumnReusedBytes'] for r in runtimes})
        setup_rows.append([*key,interval([min(values),max(values)]),interval([min(prep),max(prep)]),
                           interval([min(columns),max(columns)]),','.join(str(v) for v in added),','.join(str(v) for v in reused)])
    table(lines,['Engine','Backend','Features','Candidate','Recorded startup range ms','Preparation wall range ms','Consumer-column build range ms','Added bytes','Reused bytes'],setup_rows)
    lines.extend(['## Attribution status counts', '',
                  'Counts are descriptive workload classifications, not pooled trials, significance or vote-based selection.',
                  'Zero/timer uncertainty or overlapping individual/trial ranges has no finite break-even and no heuristic pass.', ''])
    grouped = defaultdict(Counter)
    for comparison in comparisons:
        grouped[(comparison['control'],comparison['candidate'],comparison['task'])][comparison['status']] += 1
    table(lines,['Control','Candidate','Task','Status counts'],
          [[*key,'; '.join(f'{status}: {count}' for status,count in sorted(counts.items()))] for key,counts in sorted(grouped.items())])
    lines.extend(['## Every matched completed-task comparison', '',
                  'Control/candidate ranges below are the range of three trial medians, milliseconds. Saving is C−K; positive favors candidate.',
                  'All screen decisions use unrounded JSON; rounded display never changes a marginal outcome. No resolved number is given for unresolved break-even.', ''])
    table(lines,['Engine','Backend','Features','Selectivity','Task','Control → candidate','Control median range ms','Candidate median range ms','Saving range ms','Relative saving range','Status','Prep break-even queries'],
          [[c['engine'],c['backend'],c['size'],c['kind'],c['task'],c['control']+' → '+c['candidate'],interval(c['controlTrialMedianRangeMs']),
            interval(c['candidateTrialMedianRangeMs']),interval(c['savingRangeMs']),interval(c['relativeSavingRange']),c['status'],
            interval(c['resolvedBreakEvenRangeQueries']) if c['resolvedBreakEvenRangeQueries'] is not None else 'no finite break-even'] for c in comparisons])
    lines.extend(['## Corresponding TypeScript versus Rust/Wasm', '',
                  'Each row holds the candidate representation fixed. Positive saving favors Wasm over the corresponding optimized TypeScript path.',
                  'No comparison with an unoptimized historical wall time is used. Startup/preparation and observed variation still apply.', ''])
    table(lines,['Engine','Features','Selectivity','Task','Candidate','TS median range ms','Wasm median range ms','Saving range ms','Relative saving range','Status','Additional prep queries'],
          [[c['engine'],c['size'],c['kind'],c['task'],c['candidate'],interval(c['controlTrialMedianRangeMs']),interval(c['candidateTrialMedianRangeMs']),
            interval(c['savingRangeMs']),interval(c['relativeSavingRange']),c['status'],
            interval(c['resolvedBreakEvenRangeQueries']) if c['resolvedBreakEvenRangeQueries'] is not None else 'no finite break-even'] for c in backends])
    lines.extend(['## Secondary local-copy gather', '',
                  'Equal-value local copies from public canonical rows; not private-column, request, kernel, lazy-map or completed-geometry timing.',
                  'Individual trial medians and fixed-batch amortized medians remain separate. Gather-only results cannot satisfy the primary expansion heuristic.', ''])
    gather_groups=defaultdict(list)
    for runtime in summary['secondaryGather']:
        for cell in runtime['cells']:
            key=tuple(runtime[k] for k in ['engine','backend','size'])+(cell['source'],cell['access'])
            gather_groups[key].append((runtime,cell))
    gather_rows=[]
    for key,observations in sorted(gather_groups.items()):
        individual=[c['stats']['median'] for _,c in observations]
        batch=[c['batchAmortizedStats']['median'] for _,c in observations]
        payload=sorted({r['diagnosticColumnBytes'] for r,_ in observations})
        gather_rows.append([*key,interval([min(individual),max(individual)]),interval([min(batch),max(batch)]),','.join(str(v) for v in payload)])
    table(lines,['Engine','Backend','Features','Source','Access','Individual trial median range ms','Batch-amortized trial median range ms','Local column payload bytes'],gather_rows)
    lines.extend(['## Full supporting tables', '',
                  f'- `{directory}/workloads.md`: recommendation and rejected/inconclusive candidates for every completed workload.',
                  f'- `{directory}/row-columns.md` / `row-columns.json`: matched preparation, four tasks and added/reused payload.',
                  f'- `{directory}/memory.md` / `memory.csv`: all 10k-only stages/orders, null metrics, explicit payload versus observations.',
                  f'- `{directory}/setup.json`: cold-start/import/compile/preparation/output allocations/reference/disposal.',
                  f'- `{directory}/trials.csv`: each raw-derived median/p95/min/max and batch throughput; no pooled independent samples.',
                  '', 'Canonical rows retained; original kernels already typed; additional columns 16N+8M, reused0; map-key representations differ.',
                  'Wasm capacity is not live JS heap. GC/OS return, peaks, representative licensed biology, Safari, controlled hardware and actual rendering/GPU/input-to-frame are not established.',
                  'Arrow/Parquet/SQL and any production migration need separate scoped requirements and authorization.', ''])
    return '\n'.join(lines)+'\n'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    if args.out.exists():
        raise FileExistsError('Exclusive decision output exists')
    result=present(read(args.input))
    with args.out.open('x') as stream:
        stream.write(result)


if __name__ == '__main__':
    try:
        main()
    except (KeyError,OSError,TypeError,ValueError) as error:
        print(f'Decision presentation refused: {error}',file=sys.stderr)
        sys.exit(1)
