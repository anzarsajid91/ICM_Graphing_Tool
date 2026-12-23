"""Source-bound native Detriment qualification contract.
Synthetic-only fixtures. Keep legacy arithmetic available but unqualified.
"""
from copy import deepcopy
from datetime import datetime, timezone, timedelta
import hashlib, json, tempfile, unittest
from pathlib import Path
from icm_workbench.detriment_api import detriment_result, detriment_scenario_batch

def config_basis(source):
    if source is None:
        return None
    return {
        'sha256': source.get('sha256'),
        'report_kind': source.get('report_kind'),
        'mapping': source.get('mapping') or {},
        'unit': source.get('unit') or 'auto',
        'duration_unit': source.get('duration_unit') or 'auto',
        'ground_unit': source.get('ground_unit') or 'auto',
        'flood_measure': source.get('flood_measure') or 'auto',
        'scope': (source.get('scope') or '').strip(),
        'datum': source.get('datum') or '',
        'period_start': source.get('period_start') or '',
        'period_end': source.get('period_end') or '',
        'template': (source.get('template') or '').strip(),
        'source_context': source.get('source_context') or {},
        'attribute_value': (source.get('attribute_value') or '').strip(),
        **({'duplicate_review': source['duplicate_review']} if source.get('duplicate_review') else {}),
    }

def stamp(a,b):
    return {'kind':'detriment-source-scope-v1','reviewed_at':datetime.now(timezone.utc).isoformat(),
      'basis':{'category':'flooding','counting_mode':'summary','scenario_a':config_basis(a),'scenario_b':config_basis(b),
              'ground':None,'detail_a':None,'detail_b':None}}

class Contract(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.a=self.source('a.csv',2)
        self.b=self.source('b.csv',8)
    def source(self,name,value):
        path=Path(self.tmp.name)/name
        path.write_text(f'ID,Flood volume (m³),Other volume (m³)\nSYNTHETIC-MH,{value},{value+1}\n',encoding='utf-8')
        return {'path':str(path),'name':name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
          'report_kind':'flooding','mapping':{'asset_id':'ID','value':'Flood volume (m³)'},
          'scope':'Synthetic common model basis','unit':'m³','flood_measure':'flood_volume'}
    def compare(self,a,b,att=None,threshold=0):
        criteria={'scope_confirmed':True,'threshold':threshold}
        if att is not None:criteria['scope_attestation']=att
        return json.loads(detriment_result('flooding',json.dumps(a),json.dumps(b),json.dumps(criteria)))
    def test_legacy_arithmetic_retained_without_qualification(self):
        result=self.compare(self.a,self.b)
        self.assertEqual(result['rows'][0]['delta'],6)
        self.assertFalse(result.get('qualification',{}).get('reviewed',True))
    def test_matching_current_dated_review_qualifies(self):
        result=self.compare(self.a,self.b,stamp(self.a,self.b))
        self.assertEqual(result['rows'][0]['delta'],6)
        self.assertTrue(result.get('qualification',{}).get('reviewed',False))
    def test_changed_proposed_bytes_cannot_reuse_attestation(self):
        review=stamp(self.a,self.b)
        replacement=self.source('b.csv',9)
        with self.assertRaises(ValueError):
            self.compare(self.a,replacement,review)
    def test_declared_fingerprint_must_match_actual_local_bytes(self):
        review=stamp(self.a,self.b)
        Path(self.b['path']).write_text('ID,Flood volume (m³),Other volume (m³)\nSYNTHETIC-MH,9,10\n',encoding='utf8')
        with self.assertRaises(ValueError):
            self.compare(self.a,self.b,review)
    def test_mapped_column_cannot_reuse_previous_review(self):
        review=stamp(self.a,self.b)
        b=deepcopy(self.b);b['mapping']['value']='Other volume (m³)'
        with self.assertRaises(ValueError):
            self.compare(self.a,b,review)
    def test_future_or_naive_review_dates_not_qualified(self):
        for timestamp in ((datetime.now(timezone.utc)+timedelta(days=1)).isoformat(), datetime.now().isoformat(), "invalid"):
            review=stamp(self.a,self.b);review['reviewed_at']=timestamp
            with self.assertRaises(ValueError):self.compare(self.a,self.b,review)
    def test_source_context_claim_must_match_file(self):
        self.b['source_context']={'period':{'value':'invented','basis':'source_verified'}}
        with self.assertRaises(ValueError):self.compare(self.a,self.b,stamp(self.a,self.b))
    def test_attribute_selection_bound(self):
        review=stamp(self.a,self.b)
        b=deepcopy(self.b);b['attribute_value']='other attribute'
        with self.assertRaises(ValueError):self.compare(self.a,b,review)
    def test_missing_hash_cannot_qualify(self):
        b=deepcopy(self.b);del b['sha256']
        with self.assertRaises(ValueError):self.compare(self.a,b,stamp(self.a,b))
    def test_declared_alias_scope_is_exact_and_keeps_raw_calculation(self):
        alias=self.source('alias.csv',2)
        alias['duplicate_review']={'kind':'distinct-source-declaration-v1','reviewed_at':datetime.now(timezone.utc).isoformat(),
            'sha256':alias['sha256'],'display_name':alias['name'],'duplicate_of':{'display_name':self.a['name'],'sha256':self.a['sha256']},
            'reason':'Controlled duplicate source context'}
        review=stamp(self.a,alias)
        raw=self.compare(self.a,alias)
        self.assertEqual(raw['rows'][0]['delta'],0)
        self.assertFalse(raw['qualification']['reviewed'])
        current=self.compare(self.a,alias,review)
        self.assertTrue(current['qualification']['reviewed'])
        self.assertEqual(current['qualification']['attestation']['basis']['scenario_b']['duplicate_review'],alias['duplicate_review'])
        changed=deepcopy(alias);changed['duplicate_review']['reason']='Different context'
        with self.assertRaises(ValueError):self.compare(self.a,changed,review)
        for key,value in [('reason',''),('sha256','a'*64),('display_name','other.csv'),
                          ('reviewed_at',(datetime.now(timezone.utc)+timedelta(days=1)).isoformat())]:
            changed=deepcopy(alias);changed['duplicate_review'][key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):self.compare(self.a,changed,stamp(self.a,changed))
        # A legacy review lacking the declaration cannot qualify this alias.
        old=stamp(self.a,alias);del old['basis']['scenario_b']['duplicate_review']
        with self.assertRaises(ValueError):self.compare(self.a,alias,old)
    def test_batch_stale_or_incompatible_proposal_does_not_poison_other(self):
        c=self.source('c.csv',9);stale=stamp(self.a,self.b)
        entries=[{'label':'valid','report':self.b,'scope_attestation':stamp(self.a,self.b)},
                 {'label':'stale','report':c,'scope_attestation':stale},
                 {'label':'legacy','report':c}]
        data=json.loads(detriment_scenario_batch('flooding',json.dumps(self.a),json.dumps(entries),json.dumps({'scope_confirmed':True,'threshold':0})))
        self.assertTrue(data['scenarios'][0]['result']['qualification']['reviewed'])
        self.assertEqual(data['scenarios'][0]['result']['rows'][0]['delta'],6)
        self.assertIsNone(data['scenarios'][1]['result'])
        self.assertIn('stale',data['scenarios'][1]['unavailable'])
        self.assertEqual(data['scenarios'][2]['result']['rows'][0]['delta'],7)
        self.assertFalse(data['scenarios'][2]['result']['qualification']['reviewed'])
    def fixture(self,name,category,mapping,**kwargs):
        path=Path(__file__).resolve().parents[1]/'fixtures'/'detriment'/name
        return {'path':str(path),'name':name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
                'report_kind':category,'mapping':mapping,'scope':'Synthetic common model basis',**kwargs}
    def test_source_verified_datum_cannot_contradict_declared_or_heading(self):
        def level(name,value,declared,source_datum,heading='Max level (m)'):
            path=Path(self.tmp.name)/name
            path.write_text(f'Datum: {source_datum}\nID,{heading},Ground level (m)\nSYNTHETIC-MH,{value},100\n')
            return {'path':str(path),'name':name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
                'report_kind':'level','mapping':{'asset_id':'ID','value':heading,'ground':'Ground level (m)'},'scope':'Synthetic matching scope',
                'datum':declared,'source_context':{'datum':{'value':source_datum,'basis':'source_verified'}}}
        def compare(a,b,with_review=False):
            review=stamp(a,b);review['basis']['category']='level'
            criteria={'scope_confirmed':True,'elevation_confirmed':True,'threshold':0}
            if with_review:criteria['scope_attestation']=review
            return json.loads(detriment_result('level',json.dumps(a),json.dumps(b),json.dumps(criteria)))
        a=level('level-a.csv',99.35,'AD','AOD')
        b=level('level-b.csv',99.65,'AD','AOD')
        for reviewed in (False,True):
            with self.assertRaisesRegex(ValueError,'datum'):compare(a,b,reviewed)
        a=level('level-a.csv',99.35,'AOD','AOD')
        b=level('level-b.csv',99.65,'AOD','AOD')
        self.assertAlmostEqual(compare(a,b,True)['rows'][0]['delta'],.3)
        a=level('level-a.csv',99.35,'','AD','Max level (m AOD)')
        b=level('level-b.csv',99.65,'','AD','Max level (m AOD)')
        with self.assertRaisesRegex(ValueError,'datum'):compare(a,b)
    def test_level_ground_datum_and_physical_source_bound(self):
        mapping={'asset_id':'ID','value':'Max level (m)','ground':'Ground level (m)'}
        a=self.fixture('level-a.csv','level',mapping,datum='AOD')
        b=self.fixture('level-b.csv','level',mapping,datum='AOD')
        ground=self.fixture('ground.csv','ground',{'asset_id':'ID','ground':'Ground level (m)'},datum='AOD')
        review=stamp(a,b);review['basis'].update(category='level',ground=config_basis(ground))
        criteria={'scope_confirmed':True,'elevation_confirmed':True,'threshold':0,'freeboard_required':0.5,'scope_attestation':review}
        def compare(g):return json.loads(detriment_result('level',json.dumps(a),json.dumps(b),json.dumps(criteria),json.dumps(g)))
        r=compare(ground);mh=next(row for row in r['rows'] if row['asset_id']=='MH01')
        self.assertTrue(r['qualification']['reviewed'])
        self.assertAlmostEqual(mh['delta'],0.3)
        self.assertAlmostEqual(mh['freeboard_a'],0.65)
        self.assertAlmostEqual(mh['freeboard_b'],0.35)
        with self.assertRaises(ValueError):compare(None)
        with self.assertRaises(ValueError):compare(dict(ground,datum='AD'))
    def test_spill_summary_with_optional_detail_record_bound(self):
        period={'period_start':'2025-01-01','period_end':'2026-01-01','template':'same threshold and method'}
        mapping={'asset_id':'CSO ID','count':'Spill count','duration':'Total duration of exceedances (h)'}
        a=self.fixture('spill-a.csv','spill_summary',mapping,**period)
        b=self.fixture('spill-b.csv','spill_summary',mapping,**period)
        detail_mapping={'asset_id':'CSO ID','duration':'Exceedance duration (mins)','start':'Start of exceedance (Absolute)','end':'End of exceedance (Absolute)'}
        da=self.fixture('detail-a.csv','spill_detail',detail_mapping,**period)
        db=self.fixture('detail-b.csv','spill_detail',detail_mapping,**period)
        review=stamp(a,b);review['basis'].update(category='spill',detail_a=config_basis(da),detail_b=config_basis(db))
        criteria={'scope_confirmed':True,'counting_mode':'summary','scope_attestation':review}
        def compare(detail):return json.loads(detriment_result('spill',json.dumps(a),json.dumps(b),json.dumps(criteria),'null',json.dumps(da),json.dumps(detail)))
        r=compare(db);row=next(row for row in r['rows'] if row['asset_id']=='CSO01')
        self.assertTrue(r['qualification']['reviewed'])
        self.assertEqual(row['delta'],3)
        self.assertEqual(row['duration_delta_hours'],4)
        with self.assertRaises(ValueError):compare(da)
        with self.assertRaises(ValueError):compare(None)
    def test_empty_scope_legacy_only(self):
        a=dict(self.a,scope='');b=dict(self.b,scope='')
        self.assertFalse(self.compare(a,b)['qualification']['reviewed'])
        with self.assertRaises(ValueError):self.compare(a,b,stamp(a,b))
    def test_requested_missing_batch_detail_withholds_only_affected(self):
        entries=[{'label':'valid','report':self.b,'scope_attestation':stamp(self.a,self.b)},
                 {'label':'missing detail','report':self.b,'detail_requested':True}]
        data=json.loads(detriment_scenario_batch('flooding',json.dumps(self.a),json.dumps(entries),json.dumps({'scope_confirmed':True})))
        self.assertTrue(data['scenarios'][0]['result']['qualification']['reviewed'])
        self.assertIsNone(data['scenarios'][1]['result'])
    def test_decision_tolerance_change_preserves_source_scope_review(self):
        review=stamp(self.a,self.b)
        result=self.compare(self.a,self.b,review,threshold=8)
        self.assertEqual(result['rows'][0]['delta'],6)
        self.assertTrue(result.get('qualification',{}).get('reviewed',False))

if __name__=='__main__':
    unittest.main(verbosity=2)
