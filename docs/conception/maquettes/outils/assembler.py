import re,sys,base64,mimetypes,os
src,out=sys.argv[1:3]; mimetypes.add_type('font/woff2','.woff2'); mimetypes.add_type('image/webp','.webp')
def uri(p):
    f=os.path.normpath(os.path.join(src,p)); return 'data:%s;base64,%s'%(mimetypes.guess_type(f)[0],base64.b64encode(open(f,'rb').read()).decode())
R=re.compile(r'(?<=["\'(`])((?:\.\./|\./)?[\w./-]+\.(?:webp|jpg|png|svg|woff2|mp4))(?=["\')`])')
def inl(t): return R.sub(lambda m: uri(m[1]) if os.path.exists(os.path.join(src,m[1])) else (print('ABSENT',m[1]) or m[1]),t)
h=inl(open(src+'/index.html').read())
h=re.sub(r'<link[^>]*href="(style\.css)"[^>]*>',lambda m:'<style>'+inl(open(src+'/style.css').read())+'</style>',h)
def js(m):
    a=m[1]; t=inl(open(src+'/script.js').read()).replace('</script','<\\/script')
    return ('<script%s>'%(' type="module"' if ('module' in a or 'defer' in a) else ''))+t+'</script>'
h=re.sub(r'<script([^>]*)src="script\.js"[^>]*></script>',js,h)
open(out,'w').write(h); print(os.path.getsize(out)//1024,'Ko','reste:',re.findall(r'(?:src|href)="(?!data:|#|https?:|mailto)[^"]*"',h)[:5])
