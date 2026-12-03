using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public static class SpriteCPU_V4 {
 static byte B(double v){return (byte)Math.Max(0,Math.Min(255,Math.Round(v)));}
 static byte[] Read(Bitmap b){var r=new Rectangle(0,0,b.Width,b.Height);var d=b.LockBits(r,ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);try{byte[] a=new byte[b.Width*b.Height*4];for(int y=0;y<b.Height;y++)Marshal.Copy(IntPtr.Add(d.Scan0,y*d.Stride),a,y*b.Width*4,b.Width*4);return a;}finally{b.UnlockBits(d);}}
 static Bitmap Write(byte[] a,int w,int h){var b=new Bitmap(w,h,PixelFormat.Format32bppArgb);var d=b.LockBits(new Rectangle(0,0,w,h),ImageLockMode.WriteOnly,PixelFormat.Format32bppArgb);try{for(int y=0;y<h;y++)Marshal.Copy(a,y*w*4,IntPtr.Add(d.Scan0,y*d.Stride),w*4);}finally{b.UnlockBits(d);}return b;}
 static double Dist(byte[] a,int i,int[] c){double x=a[i]-c[0],y=a[i+1]-c[1],z=a[i+2]-c[2];return Math.Sqrt(x*x+y*y+z*z);}
 static void Clear(byte[] a,int p){int i=p*4;a[i]=a[i+1]=a[i+2]=a[i+3]=0;}
 static void MainComponent(byte[] a,int w,int h,int minArea,int near){
  int n=w*h; int[] labels=new int[n], q=new int[n]; var comps=new List<int[]>(); comps.Add(new int[5]);int label=0,best=0,bestSize=0;
  for(int p=0;p<n;p++){
   if(labels[p]!=0 || a[p*4+3]<=8)continue;
   label++; int head=0,tail=1; q[0]=p;labels[p]=label;int l=w,r=0,t=h,b=0;
   while(head<tail){int v=q[head++],x=v%w,y=v/w;l=Math.Min(l,x);r=Math.Max(r,x);t=Math.Min(t,y);b=Math.Max(b,y);
    for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){
     int xx=x+dx,yy=y+dy;if(xx<0||xx>=w||yy<0||yy>=h)continue;int z=yy*w+xx;
     if(labels[z]==0 && a[z*4+3]>8){labels[z]=label;q[tail++]=z;}
    }
   }
   comps.Add(new int[]{tail,l,t,r,b}); if(tail>bestSize){bestSize=tail;best=label;}
  }
  if(best==0)return;bool[] keep=new bool[label+1];keep[best]=true;int[] m=comps[best];
  for(int k=1;k<=label;k++){if(k==best)continue;int[] c=comps[k];int dx=Math.Max(0,Math.Max(m[1]-c[3],c[1]-m[3]));int dy=Math.Max(0,Math.Max(m[2]-c[4],c[2]-m[4]));keep[k]=c[0]>=minArea && dx*dx+dy*dy<=near*near;}
  for(int p=0;p<n;p++)if(!keep[labels[p]])Clear(a,p);
 }
 static void RemoveShadow(byte[] a,int w,int h){
  int l=w,r=-1,t=h,b=-1;int[] row=new int[h];
  for(int y=0;y<h;y++)for(int x=0;x<w;x++)if(a[(y*w+x)*4+3]>63){row[y]++;l=Math.Min(l,x);r=Math.Max(r,x);t=Math.Min(t,y);b=Math.Max(b,y);}
  if(r<l||b-t<24)return; int hh=b-t+1,ww=r-l+1;
  // Look for a sudden, sustained widening in the bottom 12% of the sprite.
  // Only trim if a broad horizontal shadow is detected.
  for(int y=Math.Max(t+6,b-(int)Math.Round(hh*.12));y<b-2;y++){
   double baseline=0;for(int j=y-6;j<y;j++)baseline+=row[j]/6.0;
   int peak=0;for(int j=y;j<=b;j++)peak=Math.Max(peak,row[j]);
   if(baseline<=ww*.06 || row[y]<baseline*1.5 || peak<baseline*2.4)continue;
   bool[] support=new bool[w],keep=new bool[w];
   for(int x=l;x<=r;x++){int hits=0;for(int j=y-6;j<y;j++)if(a[(j*w+x)*4+3]>63)hits++;support[x]=hits>=4;}
   int minRun=Math.Max(3,(int)Math.Round(ww*.035));int pad=Math.Max(2,(int)Math.Round(ww*.016));
   for(int x=l;x<=r;){if(!support[x]){x++;continue;}int start=x;while(x<=r&&support[x])x++;
    if(x-start>=minRun)for(int j=Math.Max(0,start-pad);j<Math.Min(w,x+pad);j++)keep[j]=true;
   }
   if(Array.IndexOf(keep,true)<0)return;
   int end=y+Math.Max(4,(int)Math.Round(hh*.024));
   for(int yy=y;yy<=b;yy++)for(int x=0;x<w;x++)if(yy>=end||!keep[x])Clear(a,yy*w+x);
   return;
  }
 }
 static double Clamp(double x,double lo,double hi){return Math.Max(lo,Math.Min(hi,x));}
 static void Push(int p,bool[] seen,int[] q,ref int tail,double[] dist,double limit){if(!seen[p]&&dist[p]<=limit){seen[p]=true;q[tail++]=p;}}
 static int Median(List<int> s){s.Sort();return s[s.Count/2];}
 public static Bitmap Key(Bitmap b,int tol,int soft,int hole,bool keepFragments,bool keepShadow,int trimBottom,int minArea,int near,int edgeRadius,bool forceMagenta){
  int w=b.Width,h=b.Height,n=w*h;byte[] a=Read(b);int[] bg=new int[3];
  var samples=new List<int>[] {new List<int>(),new List<int>(),new List<int>()};var edge=new List<int>();int transparent=0,total=0;
  int step=Math.Max(1,Math.Min(w,h)/160);int band=Math.Max(1,Math.Min(5,Math.Min(w,h)/4));
  for(int y=0;y<h;y+=step)for(int x=0;x<w;x+=step)if(x<band||x>=w-band||y<band||y>=h-band){int i=(y*w+x)*4;total++;if(a[i+3]<32){transparent++;continue;}if(a[i+3]<200)continue;edge.Add(i);}
  if(edge.Count>0 && transparent<total*.6){
   foreach(int i in edge){if(forceMagenta && !(a[i+2]>a[i+1]+20 && a[i]>a[i+1]+12))continue;for(int c=0;c<3;c++)samples[c].Add(a[i+c]);}
   if(samples[0].Count==0)throw new InvalidOperationException("No magenta border detected. Use -AutoColor for other backgrounds.");
   for(int c=0;c<3;c++)bg[c]=Median(samples[c]);
   // Robust noise estimate from actual border, not the ideal RGB(255,0,255).
   var noise=new List<double>();foreach(int i in edge)noise.Add(Dist(a,i,bg));noise.Sort();double jitter=Math.Min(20,noise[(int)((noise.Count-1)*.75)]);
   double outer=tol+Math.Min(12,jitter*.5),inner=hole+Math.Min(10,jitter*.5);
   bool pinkKey = Math.Min(bg[0], bg[2]) - bg[1] > 65;
   double[] dist = new double[n];
   for (int p = 0; p < n; p++) {
    int i = p * 4;
    if (a[i+3] == 0) continue;
    dist[p] = Dist(a, i, bg);
    // GIF compression introduces lighter shades of the same pink inside holes.
    if (pinkKey && Math.Min(a[i], a[i+2]) - a[i+1] > 65) {
     double lightness = Math.Max(0, a[i+1] - bg[1]);
     double hueError = Math.Abs((a[i+2] - a[i]) - (bg[2] - bg[0]));
     double shade = Math.Max(Math.Abs(a[i] - bg[0]), Math.Abs(a[i+2] - bg[2]));
     dist[p] = Math.Min(dist[p], shade + lightness * .25 + hueError * .5);
    }
   }
   bool[] seen=new bool[n];int[] q=new int[n];int head=0,tail=0;
   for(int x=0;x<w;x++){Push(x,seen,q,ref tail,dist,outer+soft);Push((h-1)*w+x,seen,q,ref tail,dist,outer+soft);}for(int y=0;y<h;y++){Push(y*w,seen,q,ref tail,dist,outer+soft);Push(y*w+w-1,seen,q,ref tail,dist,outer+soft);}
   while(head<tail){int p=q[head++],x=p%w,y=p/w;if(x>0)Push(p-1,seen,q,ref tail,dist,outer+soft);if(x<w-1)Push(p+1,seen,q,ref tail,dist,outer+soft);if(y>0)Push(p-w,seen,q,ref tail,dist,outer+soft);if(y<h-1)Push(p+w,seen,q,ref tail,dist,outer+soft);}
   double[] alpha=new double[n];for(int p=0;p<n;p++)alpha[p]=seen[p]?Clamp((dist[p]-outer)/soft,0,1):1;
   // Enclosed holes: require a connected patch of near-background color, not isolated pink pixels.
   if(hole>0){double grow = pinkKey ? Math.Max(inner,outer+soft) : inner; bool[] visited=(bool[])seen.Clone();for(int p=0;p<n;p++){
    if(visited[p]||dist[p]>inner)continue;head=0;tail=0;Push(p,visited,q,ref tail,dist,grow);
    int strong=0;while(head<tail){int z=q[head++],x=z%w,y=z/w;if(dist[z]<=Math.Max(8,inner*.65))strong++;if(x>0)Push(z-1,visited,q,ref tail,dist,grow);if(x<w-1)Push(z+1,visited,q,ref tail,dist,grow);if(y>0)Push(z-w,visited,q,ref tail,dist,grow);if(y<h-1)Push(z+w,visited,q,ref tail,dist,grow);}
    if(tail>=4 && strong>=Math.Max(2,tail/(pinkKey ? 12 : 4)))for(int k=0;k<tail;k++)alpha[q[k]]=0;
   }}
   for(int p=0;p<n;p++)if(a[p*4+3]==0)alpha[p]=0;
   // Edge-only color decontamination. Fit observed RGB = foreground*alpha + background*(1-alpha).
   double[] matte=(double[])alpha.Clone();byte[] src=(byte[])a.Clone();
   for(int y=0;y<h;y++)for(int x=0;x<w;x++){
    int p=y*w+x,i=p*4;if(matte[p]<=.025){Clear(a,p);continue;}
    bool border=false;for(int dy=-1;dy<=1&&!border;dy++)for(int dx=-1;dx<=1;dx++){int xx=x+dx,yy=y+dy;if(xx>=0&&xx<w&&yy>=0&&yy<h&&matte[yy*w+xx]<.12){border=true;break;}}
    double v=matte[p];int best=-1;double score=double.MaxValue,fit=1;
    if(border||v<.99){for(int dy=-edgeRadius;dy<=edgeRadius;dy++)for(int dx=-edgeRadius;dx<=edgeRadius;dx++){
     int xx=x+dx,yy=y+dy;if(xx<0||xx>=w||yy<0||yy>=h||dx*dx+dy*dy==0)continue;int z=yy*w+xx,j=z*4;if(matte[z]<.995||src[j+3]<220||dist[z]<outer+soft+8)continue;
     double dot=0,len=0;for(int c=0;c<3;c++){double f=src[j+c]-bg[c];dot+=(src[i+c]-bg[c])*f;len+=f*f;}if(len<900)continue;double t=Clamp(dot/len,0,1);double err=0;for(int c=0;c<3;c++){double e=src[i+c]-bg[c]-t*(src[j+c]-bg[c]);err+=e*e;}double s=err+5*(dx*dx+dy*dy);if(s<score){score=s;fit=t;best=j;}
    }}
    if(best>=0 && score<450 && fit<.96 && fit>.02 && (dist[p]<outer+soft+35 || (pinkKey && Math.Min(src[i],src[i+2])-src[i+1]>15))){v=Math.Min(v,fit);for(int c=0;c<3;c++)a[i+c]=B(src[best+c]);}
    else if(v<.99){for(int c=0;c<3;c++)a[i+c]=B((src[i+c]-(1-v)*bg[c])/Math.Max(.12,v));}
    if(v<.035)Clear(a,p);else a[i+3]=B(src[i+3]*v);
   }
  }
  if(!keepFragments)MainComponent(a,w,h,minArea,near);
  if(!keepShadow)RemoveShadow(a,w,h);
  if(trimBottom>0){int bottom=-1;for(int p=0;p<n;p++)if(a[p*4+3]>16)bottom=Math.Max(bottom,p/w);for(int y=Math.Max(0,bottom-trimBottom+1);y<=bottom;y++)for(int x=0;x<w;x++)Clear(a,y*w+x);}
  return Write(a,w,h);
 }
 public static Rectangle Bounds(Bitmap b){byte[] a=Read(b);int l=b.Width,t=b.Height,r=-1,d=-1;for(int y=0;y<b.Height;y++)for(int x=0;x<b.Width;x++)if(a[(y*b.Width+x)*4+3]>16){l=Math.Min(l,x);r=Math.Max(r,x);t=Math.Min(t,y);d=Math.Max(d,y);}return r<0?Rectangle.Empty:Rectangle.FromLTRB(l,t,r+1,d+1);}
 // A narrow positive kernel softens staircase corners before scaling. Blend
 // premultiplied samples so invisible RGB cannot darken fine outlines.
 static byte[] SmoothContour(byte[] source, int width, int height) {
  byte[] result = (byte[])source.Clone();
  for (int y = 1; y < height-1; y++) {
   for (int x = 1; x < width-1; x++) {
    int i = (y*width+x)*4;
    int center = source[i+3];
    int left = i-4, right = i+4, up = i-width*4, down = i+width*4;
    int adjacent = source[left+3]+source[right+3]+source[up+3]+source[down+3];
    if ((center == 0 && adjacent == 0) || (center == 255 && adjacent == 1020)) continue;
    int coverage = 12*center + adjacent;
    if (coverage == 0) continue;
    result[i+3] = B(coverage/16.0);
    for (int c=0; c<3; c++) {
     int sum = 12*center*source[i+c] + source[left+3]*source[left+c]
       + source[right+3]*source[right+c] + source[up+3]*source[up+c] + source[down+3]*source[down+c];
     result[i+c] = B((double)sum/coverage);
    }
   }
  }
  return result;
 }
 static double Sinc(double x){if(Math.Abs(x)<1e-9)return 1;double p=Math.PI*x;return Math.Sin(p)/p;}
 static double Lanczos(double x){x=Math.Abs(x);return x>=3?0:Sinc(x)*Sinc(x/3);}
 static byte[] Denoise(byte[] a,int w,int h,int amount){if(amount==0)return a;byte[] o=(byte[])a.Clone();double strength=amount/100.0;
  for(int y=1;y<h-1;y++)for(int x=1;x<w-1;x++){int i=(y*w+x)*4;if(a[i+3]<245)continue;double[] sum=new double[3];double weight=0;
   for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){int j=i+(dy*w+dx)*4;if(a[j+3]<245)continue;double d=0;for(int c=0;c<3;c++){double v=a[i+c]-a[j+c];d+=v*v;}double wt=Math.Exp(-d/500.0)/(1+dx*dx+dy*dy);weight+=wt;for(int c=0;c<3;c++)sum[c]+=wt*a[j+c];}
   if(weight>0)for(int c=0;c<3;c++)o[i+c]=B(a[i+c]+strength*(sum[c]/weight-a[i+c]));
  }return o;
 }
 public static Bitmap Finish(Bitmap src,Rectangle crop,int scale,int sharp,int denoise){
  int sw=crop.Width,sh=crop.Height,w=sw*scale,h=sh*scale;byte[] source=Read(src),a=new byte[sw*sh*4];for(int y=0;y<sh;y++)Array.Copy(source,((crop.Y+y)*src.Width+crop.X)*4,a,y*sw*4,sw*4);
  a=SmoothContour(a,sw,sh); a=Denoise(a,sw,sh,denoise);byte[] result;
  if(scale==1)result=a;else{
   // Separable Lanczos3 in premultiplied alpha; fully transparent RGB never leaks into the sprite.
   float[] tmp=new float[w*sh*4];
   int[,] idx=new int[w,6];double[,] wt=new double[w,6];
   for(int x=0;x<w;x++){double u=(x+.5)/scale-.5;int s=(int)Math.Floor(u)-2;double norm=0;for(int k=0;k<6;k++){idx[x,k]=s+k;wt[x,k]=Lanczos(u-s-k);norm+=wt[x,k];}for(int k=0;k<6;k++)wt[x,k]/=norm;}
   for(int y=0;y<sh;y++)for(int x=0;x<w;x++){int o=(y*w+x)*4;for(int k=0;k<6;k++){int xx=idx[x,k];if(xx<0||xx>=sw)continue;int i=(y*sw+xx)*4;double f=wt[x,k],al=a[i+3]/255.0;for(int c=0;c<3;c++)tmp[o+c]+=(float)(f*al*a[i+c]);tmp[o+3]+=(float)(f*a[i+3]);}}
   result=new byte[w*h*4];double[] weights=new double[6];double[] sums=new double[4];
   for(int y=0;y<h;y++){double u=(y+.5)/scale-.5;int s=(int)Math.Floor(u)-2;double norm=0;for(int k=0;k<6;k++){weights[k]=Lanczos(u-s-k);norm+=weights[k];}for(int x=0;x<w;x++){Array.Clear(sums,0,4);for(int k=0;k<6;k++){int yy=s+k;if(yy<0||yy>=sh)continue;int i=(yy*w+x)*4;for(int c=0;c<4;c++)sums[c]+=tmp[i+c]*weights[k]/norm;}int o=(y*w+x)*4;double al=Clamp(sums[3],0,255);if(al<5)continue;result[o+3]=B(al);for(int c=0;c<3;c++)result[o+c]=B(Clamp(sums[c],0,al)*255/al);}}
  }
  if(sharp==0)return Write(result,w,h);byte[] output=(byte[])result.Clone();
  // Luminance-only, alpha-aware sharpening; preserve hue and limit halos.
  for(int y=1;y<h-1;y++)for(int x=1;x<w-1;x++){int i=(y*w+x)*4;if(result[i+3]<225)continue;double center=.114*result[i]+.587*result[i+1]+.299*result[i+2],sum=0,weight=0,lo=center,hi=center;
   for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){int j=i+(dy*w+dx)*4;double al=result[j+3]/255.0;if(al<.75)continue;double v=.114*result[j]+.587*result[j+1]+.299*result[j+2];double wt=al*(dx==0?2:1)*(dy==0?2:1);sum+=v*wt;weight+=wt;lo=Math.Min(lo,v);hi=Math.Max(hi,v);}
   if(weight<=0)continue;double detail=center-sum/weight;if(Math.Abs(detail)<2)continue;double target=Clamp(center+detail*sharp/100.0,lo-5,hi+5);double delta=Clamp(target-center,-22,22);for(int c=0;c<3;c++)output[i+c]=B(result[i+c]+delta);
  }return Write(output,w,h);
 }
}
