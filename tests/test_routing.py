from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import routing
import requests


class RoutingTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cache = Path(self.tmp.name)
        self.old = routing.CACHE_DIR
        routing.CACHE_DIR = self.cache
        routing.MIN_REQUEST_INTERVAL = 0
        routing._OFFLINE_UNTIL = 0
        routing._LAST_REQUEST = 0

    def tearDown(self):
        routing.CACHE_DIR = self.old
        self.tmp.cleanup()

    @patch('routing.requests.get')
    def test_snap_success_and_cached(self, get):
        get.return_value = Mock(status_code=200, json=lambda: {'code':'Ok','waypoints':[{'location':[79.95,12.97],'distance':7.2}]})
        first = routing.snap(12.97001,79.95001)
        second = routing.snap(12.97001,79.95001)
        self.assertTrue(first['snapped'])
        self.assertEqual(first['engine'],'OSRM live')
        self.assertEqual(second['engine'],'OSRM cached')
        get.assert_called_once()

    @patch('routing.requests.get')
    def test_bad_snap_returns_unsnapped_fallback(self, get):
        get.return_value=Mock(status_code=200,json=lambda:{'code':'Ok','waypoints':[]})
        out=routing.snap(12.9,79.9)
        self.assertFalse(out['snapped'])
        self.assertEqual(out['engine'],'straight-line estimate')

    @patch('routing.requests.get')
    def test_table_maps_osrm_matrix_and_cache(self, get):
        get.return_value=Mock(status_code=200,json=lambda:{'code':'Ok','durations':[[100]],'distances':[[1200]]})
        a=routing.table([(12.9,79.9)],[(12.91,79.91)])
        b=routing.table([(12.9,79.9)],[(12.91,79.91)])
        self.assertEqual(a['durations_s'],[[100]])
        self.assertEqual(a['engine'],'OSRM live')
        self.assertEqual(b['engine'],'OSRM cached')

    @patch('routing.requests.get')
    def test_route_geojson_order_and_no_route_fallback(self, get):
        get.return_value=Mock(status_code=200,json=lambda:{'code':'Ok','routes':[{'distance':1000,'duration':80,'geometry':{'coordinates':[[79.9,12.9],[79.91,12.91]]}}]})
        out=routing.route((12.9,79.9),(12.91,79.91))
        self.assertEqual(out['coordinates'],[[12.9,79.9],[12.91,79.91]])
        self.assertEqual(out['engine'],'OSRM live')
        get.return_value=Mock(status_code=200,json=lambda:{'code':'NoRoute','routes':[]})
        failed=routing.route((12.92,79.92),(12.93,79.93))
        self.assertEqual(failed['engine'],'straight-line estimate')

    @patch('routing.requests.get', side_effect=requests.Timeout('timeout'))
    def test_timeout_has_estimate_fallback(self, get):
        out=routing.route((12.9,79.9),(12.91,79.91))
        self.assertEqual(out['engine'],'straight-line estimate')
        self.assertGreater(out['duration_s'],0)

    @patch('routing.requests.get')
    def test_table_null_is_unreachable(self, get):
        get.return_value=Mock(status_code=200,json=lambda:{'code':'Ok','durations':[[None,50]],'distances':[[None,500]]})
        out=routing.table([(12.9,79.9)],[(12.91,79.91),(12.92,79.92)])
        self.assertIsNone(out['durations_s'][0][0])
        self.assertEqual(out['durations_s'][0][1],50)

    @patch('routing.requests.get', side_effect=requests.Timeout('timeout'))
    def test_failure_opens_60_second_circuit(self, get):
        routing.route((12.8,79.8),(12.81,79.81))
        routing.route((12.82,79.82),(12.83,79.83))
        self.assertEqual(get.call_count,1)

    @patch('routing.table')
    def test_choose_ambulance_skips_none_and_busy(self, table):
        table.return_value={'durations_s':[[None],[40]],'distances_m':[[None],[900]],'engine':'OSRM live'}
        fleet=[{'id':'A1','lat':12.9,'lon':79.9,'available':True},{'id':'A2','lat':12.91,'lon':79.91,'available':True},{'id':'A3','lat':12.92,'lon':79.92,'available':False}]
        self.assertEqual(routing.choose_ambulance(fleet,(12.93,79.93))['ambulance']['id'],'A2')

    @patch('routing.table')
    def test_rank_hospitals_skips_unreachable_and_trauma_first(self, table):
        table.return_value={'durations_s':[[10,None,5]],'distances_m':[[1000,None,500]],'engine':'OSRM live'}
        hs=[{'id':'A','lat':12.9,'lon':79.9,'trauma_capable':False},{'id':'B','lat':12.91,'lon':79.91,'trauma_capable':True},{'id':'C','lat':12.92,'lon':79.92,'trauma_capable':True}]
        self.assertEqual([x['hospital']['id'] for x in routing.rank_hospitals((12.8,79.8),hs)],['C','A'])

    def test_cache_file_is_json(self):
        key=routing._cache_key('route',{'a':[12.9,79.9]})
        routing._cache_write(key,{'ok':True})
        self.assertEqual(json.loads((self.cache/f'{key}.json').read_text()),{'ok':True})

if __name__=='__main__': unittest.main()



