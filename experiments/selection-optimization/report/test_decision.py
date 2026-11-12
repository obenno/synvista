"""Presentation CLI tests with explicit synthetic literal observations only."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


CLI = Path(__file__).with_name('decision.py')
TEST_ROOT = Path(os.environ.get('SO09_REPORT_TEST_ROOT', '/data/tmp/opencode/synvista-so/evidence/so-09/report-tests'))


class DecisionCLI(unittest.TestCase):
    def fixture(self):
        TEST_ROOT.mkdir(parents=True, exist_ok=True)
        root = Path(tempfile.mkdtemp(prefix='presentation-', dir=TEST_ROOT))
        tables = root / 'tables'
        tables.mkdir()
        summary = dict(syntheticFixture=True, protocolSha256='synthetic-protocol', artifactSha256='synthetic-artifact',
                       coverage=dict(runtimes=3, byMode={'trial':3}, independentRuntimeIdentities=3, independentPages=0,
                                     primaryTaskTrialCells=3, primaryIndividualSamples=24, primaryFixedBatches=6,
                                     primaryBatchOperations=48, primaryDiagnostics=6, existingSelectionReads=12,
                                     memoryPoints=0, secondaryGatherIndividualSamples=0, secondaryGatherBatches=0,
                                     secondaryGatherBatchOperations=0, partialAttempts=[]),
                       runtimes=[], primary=[], memory=[], secondaryGather=[])
        (root / 'summary.json').write_text(json.dumps(summary))
        sample = dict(engine='node', backend='typescript', size=10000, kind='broad', task='count',
                      control='row-control', candidate='direct-count', attribution='direct versus eager count',
                      status='unresolved-sample-variation', savingRangeMs=[2,3], relativeSavingRange=[.2,.3],
                      controlTrialMedianRangeMs=[10,10], candidateTrialMedianRangeMs=[7,8],
                      resolvedBreakEvenRangeQueries=None)
        for name, value in [('comparisons.json',[sample]), ('backend-comparisons.json',[]), ('recommendations.json',[]),
                            ('row-columns.json',[]), ('setup.json',[]), ('aggregate.json',[])]:
            (tables / name).write_text(json.dumps(value))
        (root / 'input.json').write_text(json.dumps(dict(summary=str(root / 'summary.json'),tableDirectory=str(tables))))
        return root

    def invoke(self, root):
        result = subprocess.run([sys.executable,str(CLI),'--input',str(root/'input.json'),'--out',str(root/'decision.md')],
                                capture_output=True,text=True)
        (root/'stdout.txt').write_text(result.stdout)
        (root/'stderr.txt').write_text(result.stderr)
        return result

    def test_synthetic_report_keeps_unresolved_savings_distinct_from_expansion(self):
        root = self.fixture()
        result = self.invoke(root)
        self.assertEqual(result.returncode,0,result.stderr)
        text = (root/'decision.md').read_text()
        self.assertIn('SYNTHETIC',text)
        self.assertIn('3',text)
        self.assertIn('24',text)
        self.assertIn('unresolved-sample-variation',text)
        self.assertIn('2–3',text)
        self.assertIn('no finite break-even',text)
        self.assertIn('not a production',text)
        self.assertIn('workloads.md',text)
        self.assertIn('row-columns.md',text)
        self.assertIn('memory.md',text)

    def test_presentation_refuses_finite_break_even_on_an_unresolved_comparison(self):
        root = self.fixture()
        path = root/'tables/comparisons.json'
        comparisons = json.loads(path.read_bytes())
        comparisons[0]['resolvedBreakEvenRangeQueries'] = [1,2]
        path.write_text(json.dumps(comparisons))
        result = self.invoke(root)
        self.assertEqual(result.returncode,1)
        self.assertIn('unresolved',result.stderr)
        self.assertFalse((root/'decision.md').exists())

    def test_report_shows_startup_preparation_and_observed_columns_not_phase_sums(self):
        root = self.fixture()
        setup = [dict(engine='node',backend='typescript',size=10000,candidate='compact-columns',replica=0,
                      startup=dict(importMs=1,moduleMs=2),preparationWallMs=100,
                      preparation=dict(validationMs=90,consumerColumnsMs=3,consumerColumnBytes=176,consumerColumnReusedBytes=0),
                      allocations=[dict(kind='broad',elapsedMs=4)])]
        (root/'tables/setup.json').write_text(json.dumps(setup))
        result = self.invoke(root)
        self.assertEqual(result.returncode,0,result.stderr)
        text = (root/'decision.md').read_text()
        self.assertIn('Preparation wall',text)
        self.assertIn('176',text)
        self.assertIn('100–100',text)
        self.assertIn('3–3',text)
        self.assertIn('nonadditive',text)

    def test_secondary_gather_is_labeled_local_copy_and_keeps_individual_and_batch(self):
        root = self.fixture()
        path = root/'summary.json'
        summary = json.loads(path.read_bytes())
        summary['secondaryGather'] = [dict(engine='node',backend='typescript',size=10000,replica=0,
              diagnosticColumnBuildMs=2,diagnosticColumnBytes=80,diagnosticAddressBytes=12,outputBytes=40,
              cells=[dict(source='rows',access='indexed',stats=dict(median=4,p95=8),
                          batchAmortizedStats=dict(median=3,p95=5))])]
        path.write_text(json.dumps(summary))
        result = self.invoke(root)
        self.assertEqual(result.returncode,0,result.stderr)
        text = (root/'decision.md').read_text()
        self.assertIn('Secondary local-copy gather',text)
        self.assertIn('4–4',text)
        self.assertIn('3–3',text)
        self.assertIn('80',text)
        self.assertIn('not private-column',text)

    def test_decision_output_cannot_be_overwritten(self):
        root = self.fixture()
        output=root/'decision.md'
        output.write_bytes(b'retained decision\n')
        result=self.invoke(root)
        self.assertEqual(result.returncode,1)
        self.assertIn('Exclusive',result.stderr)
        self.assertEqual(output.read_bytes(),b'retained decision\n')


if __name__ == '__main__':
    unittest.main()
