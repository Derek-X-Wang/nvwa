"""One-open, fixed-camera offline HTML comparison; no server or external assets."""
import json
from regional import edited


HTML = '''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>S955 synthetic upper-arm fold | fixed views</title>
<style>
body{margin:0;background:#151a20;color:#edf1f5;font:15px system-ui,sans-serif}main{max-width:1400px;margin:auto;padding:24px}h1{font-size:24px;margin:0 0 8px}p{color:#b8c4ce;max-width:900px}label{display:inline-block;margin:12px 20px 18px 0}select{font:inherit;background:#26303a;color:inherit;padding:6px;border:1px solid #607081;border-radius:4px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}.panel{background:#222a32;border:1px solid #3b4651;border-radius:8px;padding:12px}.panel h2{font-size:15px;margin:0 0 6px}canvas{display:block;width:100%;height:auto;background:#101419;border-radius:4px}.note{font-size:12px;color:#a6b1bb}button{font:inherit;padding:6px;background:#26303a;color:white;border:1px solid #607081;border-radius:4px}
</style></head><body><main><h1>Dual upper-arm crease · synthetic V15</h1>
<p>Independent, procedural comparison of the same coarse surface, at one fixed camera scale. The original neutral and hidden synthetic endpoint are shown beside geometric correspondence variants. Geometry only. Dragging and camera changes are disabled.</p>
<label>Slider <select id="state"><option value="1">1.0 · endpoint</option><option value="0.5">0.5 · midpoint</option><option value="0">0.0 · neutral</option></select></label>
<label>Fixed camera <select id="camera"><option value="0">Front</option><option value="0.65">Oblique</option><option value="3.141592653589793">Back</option></select></label>
<label><input type="checkbox" id="wire"> Triangle edges</label>
<div class="grid" id="grid"></div><p class="note">All surfaces share one projection, scale, triangle lighting and crop. The cameras and slider values are identical across panels. The source material is CC0 V15; all target geometry is procedural. Visual inspection pending.</p>
</main><script id="data" type="application/json">DATA</script><script>
const data=JSON.parse(document.getElementById('data').textContent);
const labels={'neutral':'Before · observed neutral','truth':'Hidden synthetic truth','nearest':'Nearest point · baseline','anchor':'Boundary alignment','chart':'Flattened chart','chart_anchor':'Chart + boundaries','chart_anchor_smooth':'Chart + boundaries + smoothing'};
const panels={};for(const [key,label] of Object.entries(labels)){let p=document.createElement('section');p.className='panel';let h=document.createElement('h2');h.textContent=label;let c=document.createElement('canvas');c.width=520;c.height=360;p.append(h,c);document.getElementById('grid').append(p);panels[key]=c;}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
function render(){const val=Number(document.getElementById('state').value),a=Number(document.getElementById('camera').value),wire=document.getElementById('wire').checked;const cs=Math.cos(a),sn=Math.sin(a);for(const [key,c] of Object.entries(panels)){const ctx=c.getContext('2d');const points=key==='neutral'?data.neutral:key==='truth'?data.truth[String(val)]:data.neutral.map((p,i)=>p.map((x,j)=>x+val*data.deltas[key][i][j]));const projected=points.map(([x,y,z])=>[260+530*(cs*x+sn*z),180-530*(y-0.44),-sn*x+cs*z]);const faces=data.faces.map(f=>({f,depth:f.reduce((s,i)=>s+projected[i][2],0)/3})).sort((a,b)=>a.depth-b.depth);ctx.fillStyle='#101419';ctx.fillRect(0,0,520,360);for(const {f} of faces){const [p,q,r]=f.map(i=>projected[i]);const u=q.map((v,i)=>v-p[i]),v=r.map((w,i)=>w-p[i]);const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];const norm=Math.hypot(...n);if(!norm)continue;const luminance=.43+.52*Math.abs((n[0]*.24-n[1]*.35+n[2]*.906)/norm);const g=Math.round(clamp(luminance,0,1)*185+32);ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(q[0],q[1]);ctx.lineTo(r[0],r[1]);ctx.closePath();ctx.fillStyle=`rgb(${g},${Math.round(g*.91)},${Math.round(g*.79)})`;ctx.fill();if(wire){ctx.strokeStyle='rgba(20,23,24,.34)';ctx.lineWidth=.55;ctx.stroke();}}}}
for(const control of ['state','camera','wire'])document.getElementById(control).addEventListener('change',render);render();
</script></body></html>'''


def write_viewer(path, setup):
    stock, regions, masks, observed, permutation, sliders, target_masks, truth = setup
    # Focus on the declared upper-arm region with a common model-space crop.
    # Include all body triangles that may intersect this fixed camera crop.
    data = {
        'neutral': observed.points,
        'faces': observed.faces,
        'truth': {format(float(value), '.1f').rstrip('0').rstrip('.'): points for value, points in truth.items()},
        'deltas': {method: slider.delta for method, slider in sliders.items()},
    }
    # Round only viewer serialization (well below 0.01 mm); metrics are full precision.
    def rounded(points):
        return [[round(x, 7) for x in p] for p in points]
    data['neutral'] = rounded(data['neutral'])
    data['truth'] = {k: rounded(v) for k, v in data['truth'].items()}
    data['deltas'] = {k: rounded(v) for k, v in data['deltas'].items()}
    with path.open('x', encoding='utf-8') as stream:
        stream.write(HTML.replace('DATA', json.dumps(data, separators=(',', ':'), allow_nan=False), 1))
    print(f'Offline fixed-view comparison generated: {path} ({path.stat().st_size} bytes). Not opened.')
