import heroBrand from "@/components/landing/CateringHomeBrand.module.css";
import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { 
  Clock, Calendar, User, ArrowLeft, 
  ChevronRight, BookOpen, Share2
} from "lucide-react";
import { cn } from "@/lib/utils";
import { MarketingBrand } from "@/components/landing/MarketingBrand";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { visitorContainer, visitorSection } from "@/components/landing/VisitorGuide";
import { Reveal } from "@/components/motion/Reveal";
import { EASE, btnPress } from "@/components/motion/marketing";

interface BlogPostProps {
  title: string;
  excerpt: string;
  content: string;
  author: string;
  publishedDate: string;
  category: string;
  tags?: string[];
  coverImage?: string;
}

const theme = {
  progress: "bg-[var(--brand-link)]",
  badge: "border-[var(--linen-200)] bg-[var(--linen-100)] text-[var(--ink-950)]",
  accent: "text-[var(--brand-link)]",
};

export function BlogPost({ 
  title, 
  excerpt, 
  content, 
  author, 
  publishedDate, 
  category,
  tags = [],
  coverImage 
}: BlogPostProps) {
  const router = useRouter();
  const [readingProgress, setReadingProgress] = useState(0);
  const [activeSection, setActiveSection] = useState<string>("");
  const [tableOfContents, setTableOfContents] = useState<Array<{ id: string; title: string; level: number }>>([]);

  // Guard nullable DB columns: prop defaults only cover undefined, but
  // rows can carry null content/tags and a null published_date.
  const safeContent = content || "";
  const publishedLabel = (() => {
    const d = publishedDate ? new Date(publishedDate) : null;
    return d && !Number.isNaN(d.getTime())
      ? d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
      : null;
  })();

  // Calculate reading time (average 200 words per minute)
  const wordCount = safeContent.split(/\s+/).length;
  const readingTime = Math.ceil(wordCount / 200);

  // Extract headings for Table of Contents
  useEffect(() => {
    const headings = safeContent.match(/^#{2,3}\s+(.+)$/gm) || [];
    const toc = headings.map((heading, index) => {
      const level = heading.match(/^#+/)?.[0].length || 2;
      const title = heading.replace(/^#+\s+/, "");
      const id = `section-${index}`;
      return { id, title, level };
    });
    setTableOfContents(toc);
  }, [safeContent]);

  // Track scroll progress
  useEffect(() => {
    const handleScroll = () => {
      const windowHeight = window.innerHeight;
      const documentHeight = document.documentElement.scrollHeight - windowHeight;
      const scrolled = window.scrollY;
      const progress = (scrolled / documentHeight) * 100;
      setReadingProgress(Math.min(progress, 100));

      // Update active section
      const sections = tableOfContents.map(item => document.getElementById(item.id));
      const currentSection = sections.find(section => {
        if (!section) return false;
        const rect = section.getBoundingClientRect();
        return rect.top <= 100 && rect.bottom >= 100;
      });
      if (currentSection) {
        setActiveSection(currentSection.id);
      }
    };

    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, [tableOfContents]);

  // Scroll to section
  const scrollToSection = (id: string) => {
    const element = document.getElementById(id);
    if (element) {
      const offset = 80;
      const elementPosition = element.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({
        top: elementPosition - offset,
        behavior: "smooth",
      });
    }
  };

  // Render markdown content with IDs for headings
  const renderContent = () => {
    let sectionIndex = 0;
    const lines = safeContent.split("\n");
    
    return lines.map((line, index) => {
      // Handle headings
      if (line.match(/^#{2,3}\s+/)) {
        const level = line.match(/^#+/)?.[0].length || 2;
        const text = line.replace(/^#+\s+/, "");
        const id = `section-${sectionIndex}`;
        sectionIndex++;

        if (level === 2) {
          return (
            <h2 key={index} id={id} className={cn("mb-3 mt-8 scroll-mt-24 text-2xl font-bold sm:text-3xl", theme.accent)}>
              {text}
            </h2>
          );
        } else if (level === 3) {
          return (
            <h3 key={index} id={id} className="mb-2 mt-6 scroll-mt-24 text-xl font-semibold text-slate-800 sm:text-2xl">
              {text}
            </h3>
          );
        }
      }

      // Handle paragraphs
      if (line.trim() && !line.startsWith("#")) {
        // Check for internal links pattern: [[Page Name|/path]]
        const linkPattern = /\[\[([^\|]+)\|([^\]]+)\]\]/g;
        if (linkPattern.test(line)) {
          const parts = line.split(linkPattern);
          return (
            <p key={index} className="text-lg leading-relaxed text-slate-700 mb-4">
              {parts.map((part, i) => {
                if (i % 3 === 1) {
                  // Link text
                  const path = parts[i + 1];
                  return (
                    <a
                      key={i}
                      href={path}
                      className={cn(`font-semibold underline transition-[text-decoration-color,color] duration-200 ${EASE} hover:no-underline`, theme.accent)}
                    >
                      {part}
                    </a>
                  );
                } else if (i % 3 === 0) {
                  return <span key={i}>{part}</span>;
                }
                return null;
              })}
            </p>
          );
        }

        return <p key={index} className="text-lg leading-relaxed text-slate-700 mb-4">{line}</p>;
      }

      // Handle lists
      if (line.startsWith("- ")) {
        return (
          <li key={index} className="text-lg leading-relaxed text-slate-700 ml-6 mb-2">
            {line.replace(/^-\s+/, "")}
          </li>
        );
      }

      return <br key={index} />;
    });
  };

  return (
    <MarketingBrand>
      <LandingHeader branded />
      <main>
      {/* Reading Progress Bar */}
      <div className="fixed top-0 left-0 z-50 h-0.5 w-full bg-[var(--linen-200)]">
        <div
          className={cn("h-full transition-[width] duration-150 ease-out", theme.progress)}
          style={{ width: `${readingProgress}%` }}
        />
      </div>

      {/* Hero Section */}
      <div className={heroBrand.marketingHero + " py-9 sm:py-12 lg:py-16"}>
        <Reveal className={visitorContainer}>
          <Button
            variant="ghost"
            onClick={() => router.push("/blog")}
            className="mb-6 text-white hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Blog
          </Button>

          <Badge className={cn("mb-4", theme.badge)}>
            {category}
          </Badge>

          <h1 className="mb-4 max-w-4xl font-display text-3xl font-bold leading-tight text-white sm:text-4xl lg:text-5xl">
            {title}
          </h1>

          <p className="mb-5 max-w-2xl leading-relaxed text-[var(--ink-200)] sm:text-lg">
            {excerpt}
          </p>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[var(--ink-200)]">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4" />
              <span>{author}</span>
            </div>
            {publishedLabel && (
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4" />
                <span>{publishedLabel}</span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4" />
              <span>{readingTime} min read</span>
            </div>
          </div>
        </Reveal>
      </div>

      <div className={visitorSection}>
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,3fr)] lg:gap-8">
          {/* Table of Contents - Sticky */}
          <div className="min-w-0 lg:sticky lg:top-24">
            <Card className="rounded-2xl border-[var(--linen-200)] p-4 sm:p-5">
              <div className="flex items-center gap-2 mb-4">
                <BookOpen className="w-5 h-5 text-slate-600" />
                <h3 className="font-semibold text-slate-900">Table of Contents</h3>
              </div>
              <nav aria-label="Article sections" className="max-h-52 space-y-1 overflow-y-auto lg:max-h-[min(40vh,24rem)]">
                {tableOfContents.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => scrollToSection(item.id)}
                    className={cn(
                      `block w-full rounded-lg px-3 py-2 text-left text-sm transition-[background-color,color] duration-200 ${EASE} ${btnPress}`,
                      item.level === 3 && "pl-6 text-slate-600",
                      activeSection === item.id
                        ? cn("font-semibold", theme.accent, theme.badge)
                        : "text-slate-700 hover:bg-slate-100"
                    )}
                  >
                    {activeSection === item.id && (
                      <ChevronRight className="inline w-4 h-4 mr-1" />
                    )}
                    {item.title}
                  </button>
                ))}
              </nav>

              {/* Reading Progress */}
              <div className="mt-6 pt-6 border-t">
                <div className="flex items-center justify-between text-sm text-slate-600 mb-2">
                  <span>Reading Progress</span>
                  <span className="font-semibold">{Math.round(readingProgress)}%</span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2">
                  <div
                    className={cn("h-2 rounded-full transition-[width] duration-150 ease-out", theme.progress)}
                    style={{ width: `${readingProgress}%` }}
                  />
                </div>
              </div>

              {/* Share */}
              <Button
                variant="outline"
                className="w-full mt-4"
                onClick={() => navigator.clipboard.writeText(window.location.href)}
              >
                <Share2 className="w-4 h-4 mr-2" />
                Share Article
              </Button>
            </Card>
          </div>

          {/* Main Content */}
          <div className="min-w-0">
            <Card className="rounded-2xl border-[var(--linen-200)] p-4 sm:p-7 lg:p-9">
              {/* Featured image - the prop existed but was never rendered,
                  so the editor's image field was a dead end. */}
              {coverImage && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverImage}
                  alt={title}
                  className="mb-8 w-full max-h-[420px] rounded-xl object-cover"
                />
              )}
              <article className="prose max-w-[72ch] break-words sm:prose-lg">
                {renderContent()}
              </article>

              {/* Tags */}
              {(tags || []).length > 0 && (
                <div className="mt-12 pt-8 border-t">
                  <div className="flex flex-wrap gap-2">
                    {(tags || []).map((tag) => (
                      <Badge key={tag} variant="outline" className="text-sm">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {/* Related Articles CTA */}
              <Reveal className="mt-8 rounded-2xl border border-[var(--linen-200)] bg-[var(--green-50)] p-5 text-[var(--ink-950)] sm:p-7">
                <h3 className="text-2xl font-bold mb-4">Ready to Grow Your Catering Business?</h3>
                <p className="mb-6 text-[var(--linen-600)]">
                  Explore our platform features and see how we can help you scale.
                </p>
                <div className="flex flex-wrap gap-4">
                  <Button
                    onClick={() => router.push("/features")}
                    className="bg-brand-primary text-primary-foreground hover:bg-[var(--brand-primary-hover)]"
                  >
                    Explore Features
                  </Button>
                  <Button
                    onClick={() => router.push("/pricing")}
                    variant="outline"
                    className="border-[#8a8174] bg-white text-[var(--ink-950)] hover:bg-[var(--linen-100)]"
                  >
                    View Pricing
                  </Button>
                </div>
              </Reveal>
            </Card>
          </div>
        </div>
      </div>
      </main>
      <LandingFooter branded />
    </MarketingBrand>
  );
}