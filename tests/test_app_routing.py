from __future__ import annotations
import sys
import unittest
import io
import re
import base64
import os
import numpy as np
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import app

class AppRoutingContractTests(unittest.TestCase):
    def setUp(self):
        app.INCIDENTS.clear(); app.EVENT_IDS.clear()
        self.client=app.app.test_client()

    @patch('cv2.imencode', return_value=(True, type('Encoded', (), {'tobytes': lambda self: b'annotated-jpeg'})()))
    @patch('cv2.imread')
    @patch('app.run_vehicle_workflow', return_value={
        'output_name':'predictions','image':{'width':640,'height':480},
        'predictions':[{'class':'car','confidence':0.48,'x':10,'y':10,'width':8,'height':8}],
    })
    def test_roboflow_image_endpoint_returns_annotated_image(self, infer, read_image, encode):
        import numpy as np
        read_image.return_value = np.zeros((24, 24, 3), dtype=np.uint8)
        result=self.client.post('/model/roboflow-predict', data={
            'image':(io.BytesIO(b'placeholder'), 'sample.jpg'),
        }, content_type='multipart/form-data')
        self.assertEqual(result.status_code,200)
        self.assertEqual(result.json['output_name'],'predictions')
        self.assertEqual(result.json['predictions'][0]['class'],'car')
        self.assertTrue(result.json['annotated_image'].startswith('data:image/jpeg;base64,'))
        self.assertEqual(base64.b64decode(result.json['annotated_image'].split(',', 1)[1]), b'annotated-jpeg')
        infer.assert_called_once()

    def test_compiled_react_control_room_is_served_by_flask(self):
        result=self.client.get('/',follow_redirects=True)
        self.assertEqual(result.status_code,200)
        html=result.get_data(as_text=True)
        self.assertIn('RoadGuard Emergency',html)
        self.assertIn('/control-room/assets/',html)
        script=re.search(r'<script[^>]+src="([^"]+)"',html)
        self.assertIsNotNone(script)
        asset=self.client.get(script.group(1))
        self.assertEqual(asset.status_code,200)
        asset.close()
        result.close()
        self.assertEqual(self.client.get('/legacy').status_code,200)

    @patch('app.routing.rank_hospitals', return_value=[])
    def test_event_id_is_idempotent_and_source_is_public(self, ranked):
        payload={'event_id':'same-event','state':'SUSPECTED_CRASH','camera_id':'CAMERA_01','source':'detector'}
        first=self.client.post('/events',json=payload)
        second=self.client.post('/events',json=payload)
        self.assertEqual(first.status_code,201)
        self.assertEqual(second.status_code,200)
        self.assertTrue(second.json['duplicate'])
        self.assertEqual(second.json['source'],'detector')
        self.assertEqual(len(app.INCIDENTS),1)

    @patch('app.get_detector_model', return_value=object())
    @patch('cv2.VideoCapture')
    def test_live_camera_unavailable_returns_actionable_503(self, capture_factory, detector):
        capture = capture_factory.return_value
        capture.isOpened.return_value = False
        result = self.client.get('/model/live')
        self.assertEqual(result.status_code, 503)
        self.assertIn('could not open live camera source', result.json['error'])
        capture.release.assert_called_once()

    @patch('cv2.imencode', return_value=(True, type('Encoded', (), {'tobytes': lambda self: b'jpeg'})()))
    @patch('app.get_detector_model')
    @patch('cv2.VideoCapture')
    def test_live_camera_streams_annotated_mjpeg(self, capture_factory, detector_factory, encode):
        class Result:
            names = {}
            boxes = []
        class Detector:
            def predict(self, **kwargs): return [Result()]
        class Capture:
            def __init__(self): self.reads = 0; self.released = False
            def isOpened(self): return True
            def read(self):
                self.reads += 1
                return (True, np.zeros((16, 16, 3), dtype=np.uint8)) if self.reads == 1 else (False, None)
            def release(self): self.released = True
        capture = Capture()
        capture_factory.return_value = capture
        detector_factory.return_value = Detector()
        result = self.client.get('/model/live', buffered=False)
        self.assertEqual(result.status_code, 200)
        self.assertIn(b'--frame\r\nContent-Type: image/jpeg', next(result.response))
        result.close()
        self.assertTrue(capture.released)

    @patch('cv2.imencode', return_value=(True, type('Encoded', (), {'tobytes': lambda self: b'jpeg'})()))
    @patch('app._simulated_video_path')
    @patch('app.get_detector_model')
    @patch('cv2.VideoCapture')
    def test_simulated_live_feed_streams_yolo_frames(self, capture_factory, detector_factory, path, encode):
        class Result:
            names = {}
            boxes = []
        class Detector:
            def predict(self, **kwargs): return [Result()]
        class Capture:
            def __init__(self): self.reads = 0; self.released = False
            def isOpened(self): return True
            def read(self):
                self.reads += 1
                return (True, np.zeros((16, 16, 3), dtype=np.uint8)) if self.reads == 1 else (False, None)
            def set(self, *_args): return True
            def release(self): self.released = True
        capture = Capture()
        capture_factory.return_value = capture
        detector_factory.return_value = Detector()
        path.return_value = Path('demo_corridor.mp4')
        result = self.client.get('/model/simulated-live', buffered=False)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.headers.get('X-RoadGuard-Feed'), 'simulated')
        self.assertIn(b'--frame\r\nContent-Type: image/jpeg', next(result.response))
        result.close()
        self.assertTrue(capture.released)

    @patch('cv2.VideoCapture')
    @patch('app.get_detector_model', return_value=object())
    @patch.dict(os.environ, {'ROADGUARD_CAMERA_SOURCE': '0'})
    def test_camera_open_failure_reports_actual_source(self, detector, capture_factory):
        capture_factory.return_value.isOpened.return_value = False
        result = self.client.get('/model/live')
        self.assertEqual(result.status_code, 503)
        self.assertIn('source 0', result.json['error'])

    def test_camera_data_keeps_original_ids_and_adds_tamil_nadu_points(self):
        result = self.client.get('/cameras')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(len(result.json), 13)
        self.assertIn('CAMERA_01', result.json)
        self.assertIn('CAMERA_02', result.json)
        self.assertEqual(result.json['CAMERA_13']['location_type'], 'SIMULATED_ORIGIN')

    @patch.dict(os.environ, {'ROBOFLOW_API_KEY': ''})
    def test_roboflow_live_reports_missing_configuration(self):
        result = self.client.get('/model/roboflow-live')
        self.assertEqual(result.status_code, 503)
        self.assertIn('Set ROBOFLOW_API_KEY', result.json['error'])

    @patch.dict(os.environ, {'ROBOFLOW_API_KEY': 'test-only-placeholder'})
    def test_roboflow_live_reports_missing_webrtc_extra(self):
        result = self.client.get('/model/roboflow-live')
        self.assertEqual(result.status_code, 503)
        self.assertIn('inference-sdk[webrtc]', result.json['error'])

    @patch('roboflow_streaming.process_video')
    def test_roboflow_video_endpoint_returns_playable_output_url(self, process):
        def write_output(_input, output):
            Path(output).write_bytes(b'mock mp4')
            return {'processed_frames': 12, 'class_counts': {'car': 4}}
        process.side_effect = write_output
        result = self.client.post('/model/roboflow-predict-video', data={
            'video': (io.BytesIO(b'mock input'), 'sample.mp4'),
        }, content_type='multipart/form-data')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json['provider'], 'Roboflow WebRTC')
        self.assertEqual(result.json['processed_frames'], 12)
        self.assertTrue(result.json['video_url'].startswith('/model/output/'))
        (app.BASE / 'static' / 'model_output' / Path(result.json['video_url']).name).unlink(missing_ok=True)

    @patch('app.routing.route')
    @patch('app.routing.choose_ambulance')
    def test_route_endpoint_returns_both_legs_after_accept(self, choose, route):
        hospital_id=next(iter(app.HOSPITALS))
        app.INCIDENTS['INC-test']={'id':'INC-test','lat':12.9,'lon':79.9,'assigned_hospital_id':hospital_id,'alerts':[]}
        choose.return_value={'ambulance':{'id':'AMB_01','lat':12.8,'lon':79.8}}
        route.return_value={'distance_m':1000,'duration_s':60,'coordinates':[[12.8,79.8],[12.9,79.9]],'engine':'OSRM cached','label':'STATIC_OSM_ESTIMATE'}
        result=self.client.get('/incidents/INC-test/route')
        self.assertEqual(result.status_code,200)
        self.assertEqual(result.json['leg_a']['engine'],'OSRM cached')
        self.assertEqual(result.json['leg_b']['label'],'STATIC_OSM_ESTIMATE')

if __name__=='__main__':unittest.main()
